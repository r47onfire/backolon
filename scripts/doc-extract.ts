import { describeCombinator } from "@r47onfire/nebula";
import {
    ALL_TAGS,
    backolonGrammar,
    BackolonVM,
    Context,
    Importer,
    IndexResolver,
    LazyBuiltinModule,
    metaNameText,
    Module,
    parseDoc,
    Task,
    type Doc,
    type PatchOp,
} from "../src";

/** Top-level documentation of everything */
export interface DocsData {
    modules: ModuleDocs[];
}

export interface ModuleDocs {
    /** The module's URL, e.g. "core:builtins". */
    name: string;
    members: MemberDocs[];
    /** Grammar patches this module registers, in order. */
    patches: PatchDocs[];
    /** Syntax rules this module's patches define (base grammar: builtins). */
    rules: RuleDocs[];
}

/** One grammar patch operation, summarized for the docs page. */
export interface PatchDocs {
    op: string;
    /** Rule the operation targets or defines. */
    rule: string;
    summary: string;
}

export interface MemberDocs {
    name: string;
    doc: Doc;
}

export interface RuleDocs {
    name: string;
    doc: Doc;
    /** The rule this one nests under in the sidebar, from its .parent tag. */
    parent: string | undefined;
    /**
     * The fixed text this rule matches, when it is a terminal (or a fixed
     * sequence/alternation of terminals), derived from its definition.
     */
    terminal: string[] | undefined;
    /**
     * Module whose patches define this rule ("core:builtins" for the base
     * grammar).
     */
    module: string;
    /** Patch summaries anchored on this rule (alternatives added, etc.). */
    patches: string[];
}

/** A VM that exists only so its core modules can be documented. */
class DocsVM extends BackolonVM {
    constructor() {
        super(new Importer(new IndexResolver(), []));
    }
    *printhook() {}
    *inputhook() {
        return "";
    }
}

const RESERVED = new Set([
    "__module__",
    "__name__",
    "__argv__",
    "__grammar__",
    "__memo__",
    "__frozen__",
    "__all__",
]);

/** Force lazy builtin module bodies to run, so their patches are recorded. */
function forceLoadAllModules(vm: DocsVM): void {
    for (const mod of Object.values(vm.modules)) {
        if (!(mod instanceof LazyBuiltinModule) || mod.loaded) continue;
        const task = new Task(vm, "__docs__", 0);
        task.gen = mod.ensureLoaded(new Context(task, mod, null, null));
        task.step();
        while (!task.done) task.sync();
    }
}

function extractModules(vm: DocsVM): ModuleDocs[] {
    // (vm.modules itself carries a __doc__ as the sys.modules member,
    // so filter to actual modules)
    return Object.values(vm.modules)
        .filter((mod) => mod instanceof Module)
        .map((mod) => ({
            name: mod.id.href,
            patches: mod.patches.map(summarizePatch),
            rules: [],
            members: [...mod.bindings.entries()]
                .filter(
                    (entry): entry is [string, any] =>
                        typeof entry[0] === "string" &&
                        !RESERVED.has(entry[0]) &&
                        mod.isExported(entry[0]),
                )
                .flatMap(([name, value]) => {
                    const docstring =
                        mod.docs.get(name) ??
                        (value as { __doc__?: string } | null)?.__doc__;
                    if (docstring === undefined) {
                        console.warn(
                            `${mod.id.href} member ${name} has no docstring`,
                        );
                        return [];
                    }
                    return [{ name, doc: parseDoc(docstring, ALL_TAGS)! }];
                }),
        }));
}

/**
 * The fixed texts a combinator can match, when it can only ever match fixed
 * text: a terminal, an alternation of fixed forms, or a sequence of them (an
 * augmented assignment is its base operator followed by `=`). Rule references
 * are followed into the grammar. Anything else is not a terminal and gets
 * undefined.
 */
function fixedTexts(
    def: any,
    seen: Set<string>,
    entries: Record<string, any>,
): string[] | undefined {
    switch (def.op) {
        case "opsym":
            return [def.sym];
        case "keyword":
            return [...def.options];
        case "literal":
            return typeof def.pattern === "string" ? [def.pattern] : undefined;
        case "ignored":
        case "donate":
        case "adopt":
            return fixedTexts(def.child, seen, entries);
        case "rule": {
            if (seen.has(def.name)) return undefined;
            const entry = entries[def.name];
            if (!entry || entry.params?.length) return undefined;
            return fixedTexts(entry.def, new Set(seen).add(def.name), entries);
        }
        case "alternatives": {
            const all: string[] = [];
            for (const option of def.options) {
                const texts = fixedTexts(option, seen, entries);
                if (!texts) return undefined;
                all.push(...texts);
            }
            return all;
        }
        case "sequence": {
            if (def.separator) return undefined;
            let combos = [""];
            for (const item of def.items) {
                const texts = fixedTexts(item, seen, entries);
                if (!texts) return undefined;
                combos = combos.flatMap((prefix) =>
                    texts.map(
                        (text) =>
                            prefix +
                            // keywords in sequence need a space between
                            // them ("is not"); operators do not ("+=")
                            (prefix &&
                            /[a-z]$/i.test(prefix) &&
                            /^[a-z]/i.test(text)
                                ? " "
                                : "") +
                            text,
                    ),
                );
            }
            return combos;
        }
        default:
            return undefined;
    }
}

const describeSelector = (sel: any): string =>
    sel === undefined
        ? "the end"
        : "rule" in sel
          ? `rule(${sel.rule})`
          : "kind" in sel
            ? `kind(${sel.kind})`
            : `payload(${JSON.stringify(sel.payload)})`;

/** Summarize one patch operation for the docs page. */
export function summarizePatch(op: PatchOp): PatchDocs {
    switch (op.op) {
        case "addRule":
            return { op: op.op, rule: op.name, summary: `addRule ${op.name}` };
        case "overrideRule":
            return {
                op: op.op,
                rule: op.name,
                summary: `overrideRule ${op.name}`,
            };
        case "removeRule":
            return {
                op: op.op,
                rule: op.name,
                summary: `removeRule ${op.name}`,
            };
        case "overrideAttrs":
            return {
                op: op.op,
                rule: op.name,
                summary: `overrideAttrs ${op.name}`,
            };
        case "addAlt":
            return {
                op: op.op,
                rule: op.rule,
                summary: `addAlt to ${op.rule} ${op.where ?? "after"} ${describeSelector(op.target)}: ${describeCombinator(op.body as any)}`,
            };
        case "overrideAlt":
            return {
                op: op.op,
                rule: op.rule,
                summary: `overrideAlt in ${op.rule} at ${describeSelector(op.target)}: ${describeCombinator(op.body as any)}`,
            };
        case "removeAlt":
            return {
                op: op.op,
                rule: op.rule,
                summary: `removeAlt from ${op.rule} at ${describeSelector(op.target)}`,
            };
        case "insertAbove":
            return {
                op: op.op,
                rule: op.name,
                summary: `insertAbove ${op.above}: ${op.name}`,
            };
    }
}

/**
 * Grammar docs from patch lists, uniformly: the base grammar is addRule
 * operations onto an empty grammar, and each module's recorded patches are
 * applied on top in the same way. Rules a module defines get their own entries
 * (with docstrings); alternatives anchored on an existing rule are noted on
 * that rule, in context.
 */
export function extractGrammarFromPatches(
    patchSets: { module: string; ops: readonly PatchOp[] }[],
): RuleDocs[] {
    const entries: Record<string, any> = {};
    const owners = new Map<string, string>();
    const anchored = new Map<string, string[]>();
    const order: string[] = [];
    const note = (rule: string, summary: string) =>
        anchored.set(rule, [...(anchored.get(rule) ?? []), summary]);
    for (const { module, ops } of patchSets)
        for (const op of ops) {
            switch (op.op) {
                case "addRule":
                case "overrideRule":
                case "insertAbove": {
                    if (!(op.name in entries)) order.push(op.name);
                    entries[op.name] = op.entry;
                    owners.set(op.name, module);
                    if (op.op === "insertAbove")
                        note(op.above, summarizePatch(op).summary);
                    break;
                }
                case "removeRule":
                    delete entries[op.name];
                    break;
                case "overrideAttrs":
                    if (entries[op.name])
                        entries[op.name] = { ...entries[op.name], ...op.attrs };
                    note(op.name, summarizePatch(op).summary);
                    break;
                case "addAlt":
                case "overrideAlt":
                case "removeAlt":
                    note(op.rule, `${module}: ${summarizePatch(op).summary}`);
                    break;
            }
        }
    const rules = order
        .filter((name) => name in entries)
        .map((name) => {
            const entry = entries[name];
            const module = owners.get(name) ?? "core:builtins";
            if (!entry.doc && module === "core:builtins")
                throw new Error(`grammar rule ${name} has no docstring`);
            const doc = parseDoc(
                entry.doc ?? `Rule registered by ${module} as a grammar patch.`,
                ALL_TAGS,
            )!;
            const parentMeta = doc.meta.find((m) => m.tag === "parent");
            return {
                name,
                doc,
                parent:
                    (parentMeta && metaNameText(parentMeta)) ||
                    (module !== "core:builtins" &&
                    /^(reader_macro|metagrammar)/.test(name)
                        ? "reader_macro"
                        : undefined),
                terminal: fixedTexts(entry.def, new Set([name]), entries),
                module,
                patches: anchored.get(name) ?? [],
            } satisfies RuleDocs;
        });
    // Flat order for the page is a depth-first walk of the sidebar tree, so
    // scrolling the page and reading the sidebar agree. Children keep
    // grammar-definition order.
    const children = new Map<string | undefined, RuleDocs[]>();
    const names = new Set(rules.map((r) => r.name));
    for (const rule of rules) {
        const parent =
            rule.parent !== undefined && names.has(rule.parent)
                ? rule.parent
                : undefined;
        const siblings = children.get(parent) ?? [];
        siblings.push(rule);
        children.set(parent, siblings);
    }
    const ordered: RuleDocs[] = [];
    const walk = (parent: string | undefined) => {
        for (const rule of children.get(parent) ?? []) {
            ordered.push(rule);
            walk(rule.name);
        }
    };
    walk(undefined);
    if (ordered.length !== rules.length)
        throw new Error("grammar docs tree does not reach every rule");
    return ordered;
}

export function compileAllBackolonDocs(): DocsData {
    const vm = new DocsVM();
    forceLoadAllModules(vm);
    const modules = extractModules(vm);
    // The main grammar as patches onto an empty grammar, then every
    // module's registered patches on top of it.
    const baseOps: PatchOp[] = Object.entries(backolonGrammar).map(
        ([name, entry]) => ({ op: "addRule", name, entry }) as PatchOp,
    );
    const moduleOps = Object.values(vm.modules)
        .filter((mod): mod is Module => mod instanceof Module)
        .filter((mod) => mod.patches.length > 0)
        .map((mod) => ({ module: mod.id.href, ops: mod.patches }));
    const rules = extractGrammarFromPatches([
        { module: "core:builtins", ops: baseOps },
        ...moduleOps,
    ]);
    for (const rule of rules)
        modules.find((m) => m.name === rule.module)?.rules.push(rule);
    return { modules };
}

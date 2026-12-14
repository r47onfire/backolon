import {
    ALL_TAGS,
    metaNameText,
    parseDoc,
    type Doc,
    backolonGrammar,
    Importer,
    Module,
    IndexResolver,
    BackolonVM,
} from "../src";

/** Top-level documentation of everything */
export interface DocsData {
    modules: ModuleDocs[];
    grammar: RuleDocs[];
}

export interface ModuleDocs {
    /** The module's URL, e.g. "core:builtins". */
    name: string;
    members: MemberDocs[];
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
]);

function extractModules(): ModuleDocs[] {
    const vm = new DocsVM();
    // (vm.modules itself carries a __doc__ as the sys.modules member,
    // so filter to actual modules)
    return Object.values(vm.modules)
        .filter((mod) => mod instanceof Module)
        .map((mod) => ({
            name: mod.id.href,
            members: [...mod.bindings.entries()]
                .filter(
                    (entry): entry is [string, any] =>
                        typeof entry[0] === "string" && !RESERVED.has(entry[0]),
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
function fixedTexts(def: any, seen: Set<string>): string[] | undefined {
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
            return fixedTexts(def.child, seen);
        case "rule": {
            if (seen.has(def.name)) return undefined;
            const entry = (backolonGrammar as any)[def.name];
            if (!entry || entry.params?.length) return undefined;
            return fixedTexts(entry.def, new Set(seen).add(def.name));
        }
        case "alternatives": {
            const all: string[] = [];
            for (const option of def.options) {
                const texts = fixedTexts(option, seen);
                if (!texts) return undefined;
                all.push(...texts);
            }
            return all;
        }
        case "sequence": {
            if (def.separator) return undefined;
            let combos = [""];
            for (const item of def.items) {
                const texts = fixedTexts(item, seen);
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

function extractGrammar(): RuleDocs[] {
    const rules = Object.entries(backolonGrammar).map(([name, entry]) => {
        if (!entry.doc)
            throw new Error(`grammar rule ${name} has no docstring`);
        const doc = parseDoc(entry.doc, ALL_TAGS)!;
        const parentMeta = doc.meta.find((m) => m.tag === "parent");
        const parent = parentMeta && metaNameText(parentMeta);
        return {
            name,
            doc,
            parent,
            terminal: fixedTexts(entry.def, new Set([name])),
        };
    });
    // Flat order for the page is a depth-first walk of the sidebar tree, so
    // scrolling the page and reading the sidebar agree. Children keep
    // grammar-definition order.
    const children = new Map<string | undefined, RuleDocs[]>();
    for (const rule of rules) {
        const siblings = children.get(rule.parent) ?? [];
        siblings.push(rule);
        children.set(rule.parent, siblings);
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
    return {
        modules: extractModules(),
        grammar: extractGrammar(),
    };
}

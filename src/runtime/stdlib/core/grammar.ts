import {
    adopt,
    alt,
    altFirst,
    ambient,
    bind,
    CSTNode,
    cut,
    die,
    donate,
    if_,
    ignored,
    joined,
    kw,
    lit,
    lookahead,
    no,
    nonempty,
    nothing,
    op,
    opt,
    param,
    parseToCST,
    regex,
    rep,
    rule,
    sameline,
    seq,
    ssep,
    tag,
    try_,
    yes,
    type AltSelector,
    type GrammarCombinator,
    type GrammarEntry,
} from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { last } from "lib0/array";
import { readFileSync } from "node:fs";
import { BTypeError } from "../../../errors/classes";
import { Builtin, ONE_ARG_SIG, ONE_NODE_SIG, Signature } from "../../../obj/builtin_function";
import { Ref } from "../../../obj/ref";
import { backolonGrammar } from "../../builtins";
import type { BackolonGrammarHooks } from "../../builtins/hooks";
import type { Context } from "../../context";
import { currentModule, Module } from "../../modules/module";
import { applyGrammarPatches, type PatchOp } from "../../modules/patch";
import { handleError } from "../../trycatch";
import type { BackolonVM, TaskGen } from "../../vm";
import { moduleHelper } from "../moduleHelper";
// @ts-expect-error
import grammarAst from "./grammar.bk";

/**
 * The `core:grammar` module: script-level grammar patching.
 *
 * Nothing here is in scope until imported:
 *
 *     let g = import("core:grammar");
 *     g.grammar().shout = g.seq(g.kw("keyword", "shout"), g.rule("expr"));
 *
 * `grammar()` with no argument targets the calling module; `grammar(module)`
 * targets that module explicitly. Operations are recorded in the target
 * module's patch list (so importers apply them with `use`) and also applied to
 * the target's own grammar immediately, so later statements in the same file
 * parse with the new syntax. Importing a module never applies its patches; only
 * `use` does.
 *
 * A rule handle (`grammar().foo`) acts like a reference to the rule:
 *
 * - `grammar().foo = entry` -- addRule (strict: error if it exists)
 * - `grammar().foo += alt` -- addAlt at the end (anchor with `before(selector,
 *   alt)` / `after(selector, alt)`)
 * - `grammar().foo -= selector` -- removeAlt
 * - `del grammar().foo` -- removeRule
 * - `grammar().foo.attrs = {...}` -- overrideAttrs
 * - `grammar().foo.replace(selector, alt)` -- overrideAlt
 * - `grammar().foo.override(entry)` -- overrideRule
 * - `grammar().foo.insert_above(name, entry)` -- insertAbove
 * - Reading `grammar().foo` -- the rule handle itself; `.entry` is the current
 *   entry, `.attrs` its metadata
 *
 * An entry is either a combinator (wrapped as `{def}`) or an entry object
 * `{def, doc, run, ...}` carrying {@link BackolonGrammarHooks} metadata.
 * Selectors are built with `rule_selector(name)`, `kind_selector(kind)`, and
 * `payload_selector(text)`.
 */

type Entry = GrammarEntry<string, BackolonGrammarHooks>;

const isCombinator = (v: any): v is GrammarCombinator<any, any> =>
    typeof v === "object" && v !== null && typeof v.op === "string";

const toEntry = (v: any): Entry | undefined =>
    isCombinator(v)
        ? ({ def: v } as Entry)
        : v && isCombinator(v.def)
          ? v
          : undefined;

/** Record a patch on the target module and apply it to its grammar now. */
function* record(ctx: Context, target: Module, op: PatchOp): TaskGen<any> {
    let grammar;
    try {
        grammar = applyGrammarPatches(target.grammar, [op]);
    } catch (e: any) {
        return yield* handleError(ctx, e);
    }
    target.patches.push(op);
    target.grammar = grammar;
    target.memo = {};
    return null;
}

const badEntry = (ctx: Context, v: any) =>
    handleError(ctx, new BTypeError("backolon.grammar.not_an_entry", [v]));

/** Anchored alternative wrapper for `+= before(selector, alt)`. */
class AnchoredAlt {
    constructor(
        readonly where: "before" | "after",
        readonly target: AltSelector,
        readonly body: GrammarCombinator<any, any>,
    ) {}
}

/**
 * A reference to one rule of a target module's grammar. Reading it gives the
 * handle; assignment hooks record patch operations (see module docs).
 */
export class RuleHandle extends Ref {
    override hasThis = true;
    override this_ = this;
    constructor(
        readonly target: Module,
        readonly name: string,
    ) {
        super();
    }
    override *get(_ctx: Context): TaskGen<any> {
        return this;
    }
    override *set(ctx: Context, value: any): TaskGen<any> {
        // compound assignment writes back the handle __iadd__/__isub__
        // returned; that operation already recorded itself
        if (value === this) return value;
        const entry = toEntry(value);
        if (!entry) return yield* badEntry(ctx, value);
        yield* record(ctx, this.target, {
            op: "addRule",
            name: this.name,
            entry,
        });
        return value;
    }
    override *del(ctx: Context): TaskGen<any> {
        return yield* record(ctx, this.target, {
            op: "removeRule",
            name: this.name,
        });
    }
    /** Current entry, or undefined if the rule does not exist. */
    get entry(): Entry | undefined {
        return (this.target.grammar)[this.name];
    }
    readonly __iadd__ = new Builtin(
        function* (this: RuleHandle, ctx, form): TaskGen<any> {
            const value = yield* ctx.task.eval(form as CSTNode<any>, ctx, []);
            const anchored = value instanceof AnchoredAlt ? value : undefined;
            const body = anchored ? anchored.body : value;
            if (!isCombinator(body)) return yield* badEntry(ctx, value);
            yield* record(ctx, this.target, {
                op: "addAlt",
                rule: this.name,
                body: body as any,
                ...(anchored
                    ? { target: anchored.target, where: anchored.where }
                    : {}),
            });
            return this;
        },
        {
            head: ["alt"],
            tail: [],
            byName: { alt: { kind: "macro" } },
        } as Signature<["alt"], never, [], never>,
    );
    readonly __isub__ = new Builtin(
        function* (this: RuleHandle, ctx, form): TaskGen<any> {
            const selector = yield* ctx.task.eval(form as CSTNode<any>, ctx, []);
            yield* record(ctx, this.target, {
                op: "removeAlt",
                rule: this.name,
                target: selector,
            });
            return this;
        },
        {
            head: ["selector"],
            tail: [],
            byName: { selector: { kind: "macro" } },
        } as Signature<["selector"], never, [], never>,
    );
    readonly __getattr__ = new Builtin((ctx: Context, name: any) => {
        if (name === "entry") return this.entry;
        if (name === "attrs") {
            const { def, params, ...attrs } = (this.entry ?? {});
            return attrs;
        }
        if (name === "name") return this.name;
        return handleError(
            ctx,
            new BTypeError("backolon.eval.no_attribute", [this, name]),
        );
    }, ONE_ARG_SIG);
    readonly __setattr__ = new Builtin(
        function* (this: RuleHandle, ctx, name: any, value: any): TaskGen<any> {
            if (name !== "attrs")
                return yield* handleError(
                    ctx,
                    new BTypeError("backolon.eval.no_attribute", [this, name]),
                );
            yield* record(ctx, this.target, {
                op: "overrideAttrs",
                name: this.name,
                attrs: value,
            });
            return value;
        },
        {
            head: ["name", "value"],
            tail: [],
            byName: { name: { kind: "normal" }, value: { kind: "normal" } },
        } as Signature<["name", "value"], never, [], never>,
    );
    /** OverrideAlt: replace the selected alternative. */
    readonly replace = new Builtin(
        function* (this: RuleHandle, ctx, selector, alt): TaskGen<any> {
            if (!isCombinator(alt)) return yield* badEntry(ctx, alt);
            yield* record(ctx, this.target, {
                op: "overrideAlt",
                rule: this.name,
                target: selector as AltSelector,
                body: alt as GrammarCombinator<any, never>,
            });
            return this;
        },
        {
            head: ["selector", "alt"],
            tail: [],
            byName: {
                selector: { kind: "normal" },
                alt: { kind: "normal" },
            },
        } as Signature<["selector", "alt"], never, [], never>,
        `Replace the selected alternative of this rule.
.func replace(selector, alt)
..param {selector} selector - which alternative, from [[rule_selector]], [[kind_selector]], or [[payload_selector]]
..param {combinator} alt - the replacement alternative
..returns {RuleHandle} this handle`,
    );
    /** OverrideRule: replace the whole entry. */
    readonly override = new Builtin(
        function* (this: RuleHandle, ctx, value): TaskGen<any> {
            const entry = toEntry(value);
            if (!entry) return yield* badEntry(ctx, value);
            yield* record(ctx, this.target, {
                op: "overrideRule",
                name: this.name,
                entry,
            });
            return this;
        },
        ONE_ARG_SIG,
        `Replace this rule's entry outright.
.func override(entry)
..param {combinator | entry} entry - the new definition
..returns {RuleHandle} this handle`,
    );
    /** InsertAbove: new rule above this one in the reference chain. */
    readonly insert_above = new Builtin(
        function* (this: RuleHandle, ctx, name: any, value): TaskGen<any> {
            const entry = toEntry(value);
            if (!entry) return yield* badEntry(ctx, value);
            yield* record(ctx, this.target, {
                op: "insertAbove",
                above: this.name,
                name,
                entry,
            });
            return new RuleHandle(this.target, name);
        },
        {
            head: ["name", "entry"],
            tail: [],
            byName: { name: { kind: "normal" }, entry: { kind: "normal" } },
        } as Signature<["name", "entry"], never, [], never>,
        `Define a new rule directly above this one: references to this rule elsewhere are rewritten to the new rule, whose definition should reach this rule as its fallback.
.func insert_above(name, entry)
..param {string} name - the new rule's name
..param {combinator | entry} entry - its definition
..returns {RuleHandle} a handle to the new rule`,
    );
}

/**
 * A set of new rules, as produced by \grammar{...}: grammar() += patchset adds
 * every rule (strict addRule each, atomic -- validated as a whole before any is
 * recorded). A plain record is not a PatchSet and += rejects it, so the
 * whole-set operation cannot be confused with addAlt.
 */
export class PatchSet {
    constructor(readonly entries: Record<string, Entry>) {}
    readonly __getattr__ = new Builtin((ctx: Context, name: any) => {
        if (name === "rules") return this.entries;
        return handleError(
            ctx,
            new BTypeError("backolon.eval.no_attribute", [this, name]),
        );
    }, ONE_ARG_SIG);
}

/** Record several patches atomically: validate all, then record all. */
function* recordMany(
    ctx: Context,
    target: Module,
    ops: PatchOp[],
): TaskGen<any> {
    let grammar;
    try {
        grammar = applyGrammarPatches(target.grammar, ops);
    } catch (e: any) {
        return yield* handleError(ctx, e);
    }
    target.patches.push(...ops);
    target.grammar = grammar;
    target.memo = {};
    return null;
}

/** All leaf text under a node, in order. */
const leafText = (node: CSTNode<any>): string =>
    (node.text ?? "") + (node.children ?? []).map(leafText).join("");
const namedChildren = (node: CSTNode<any>): CSTNode<any>[] =>
    (node.children ?? []).filter((c) => c.type !== null);
const leafTexts = (node: CSTNode<any>): string[] =>
    node.text !== null ? [node.text] : (node.children ?? []).flatMap(leafTexts);

/** Default run for an entry with none: value of the last named child. */
const defaultRun = new Builtin(function* (
    ctx: Context,
    node: any,
): TaskGen<any> {
    const c = namedChildren(node);
    return c.length ? yield* ctx.task.eval(last(c), ctx, []) : null;
}, ONE_NODE_SIG);
const withDefaultRun = (entry: Entry): Entry =>
    entry.run ? entry : { ...entry, run: defaultRun };

const metagrammarError = (ctx: Context, detail: string) =>
    handleError(ctx, new BTypeError("backolon.grammar.metagrammar", [detail]));

/**
 * The metagrammar behind `\grammar{...}`, as ordinary grammar rules with run
 * handlers that build combinators bottom-up -- a single parse, no string body.
 * Registered by grammar.bk; use()ing core:grammar pulls these rules and the
 * reader-macro alternative in as patches.
 *
 * V0: definitions `name ::= alt` separated by `;` or newline; alt is sequences
 * separated by `|`; a sequence is postfix items (blanks inserted between them,
 * as hand-written rules do); postfix `?`/`*`/`+`; primary is a string literal
 * (lit), a name (rule reference), kw("x")/op("x")/lit("x")/ rule(name), or (
 * alt ). No run/doc hooks in entries yet.
 */
const metagrammarPrimaryRun = new Builtin(function* (
    ctx: Context,
    node: any,
): TaskGen<any> {
    const c = namedChildren(node);
    const altNode = c.find((c) => c.type === "metagrammar_alternative");
    if (altNode) return yield* ctx.task.eval(altNode, ctx, []);
    const stringNode = c.find(
        (c) => c.type === "i_string" || c.type === "r_string",
    )!;
    const nameNodes = c.filter((c) => c.type === "name");
    if (!nameNodes.length) {
        const text = yield* ctx.task.eval(stringNode, ctx, []);
        if (typeof text !== "string")
            return yield* metagrammarError(ctx, "literal must be a string");
        return lit(text);
    }
    const name = leafText(nameNodes[0]!);
    if (!leafTexts(node).includes("(")) return rule(name);
    const argNode = stringNode ?? nameNodes[1];
    const arg = stringNode
        ? yield* ctx.task.eval(stringNode, ctx, [])
        : leafText(argNode);
    if (typeof arg !== "string")
        return yield* metagrammarError(ctx, `${name}(...) needs a string`);
    if (name === "kw") return kw("keyword", arg);
    if (name === "op") return op("operator", arg);
    if (name === "lit") return lit(arg);
    if (name === "rule") return rule(arg);
    return yield* metagrammarError(ctx, `unknown combinator call ${name}(...)`);
}, ONE_NODE_SIG);

const metagrammarPostfixRun = new Builtin(function* (
    ctx: Context,
    node: any,
): TaskGen<any> {
    const primary = namedChildren(node)[0]!;
    // a lone string primary condenses away, leaving the string node
    let combinator =
        primary.type === "i_string" || primary.type === "r_string"
            ? lit(yield* ctx.task.eval(primary, ctx, []))
            : yield* ctx.task.eval(primary, ctx, []);
    for (const text of leafTexts(node)) {
        if (text === "?") combinator = opt(combinator);
        else if (text === "*") combinator = rep(false, combinator);
        else if (text === "+") combinator = rep(true, combinator);
    }
    return combinator;
}, ONE_NODE_SIG);

const metagrammarSequenceRun = new Builtin(function* (
    ctx: Context,
    node: any,
): TaskGen<any> {
    const items: any[] = [];
    for (const kid of namedChildren(node))
        items.push(yield* ctx.task.eval(kid, ctx, []));
    if (items.length === 1) return items[0];
    const spaced: any[] = [];
    items.forEach((item, idx) => {
        if (idx) spaced.push(rule("blank"));
        spaced.push(item);
    });
    return seq(...spaced);
}, ONE_NODE_SIG);

const metagrammarAlternativeRun = new Builtin(function* (
    ctx: Context,
    node: any,
): TaskGen<any> {
    const alts: any[] = [];
    for (const kid of namedChildren(node))
        alts.push(yield* ctx.task.eval(kid, ctx, []));
    return alts.length === 1 ? alts[0] : alt(...alts);
}, ONE_NODE_SIG);

const metagrammarDefinitionRun = new Builtin(function* (
    ctx: Context,
    node: any,
): TaskGen<any> {
    const kids = namedChildren(node);
    const name = leafText(kids.find((c) => c.type === "name")!);
    const def = yield* ctx.task.eval(
        kids.find((c) => c.type === "metagrammar_alternative")!,
        ctx,
        [],
    );
    return [
        name,
        withDefaultRun({
            def,
            doc: `Rule defined by ''\\grammar{...}''.
.parent reader_macro`,
        } as Entry),
    ];
}, ONE_NODE_SIG);

const metagrammarRun = new Builtin(function* (
    ctx: Context,
    node: any,
): TaskGen<any> {
    const entries: Record<string, Entry> = {};
    for (const kid of namedChildren(node)) {
        const [name, entry] = yield* ctx.task.eval(kid, ctx, []);
        if (name in entries)
            return yield* metagrammarError(ctx, `duplicate rule ${name}`);
        entries[name] = entry;
    }
    if (!Object.keys(entries).length)
        return yield* metagrammarError(ctx, "no rule definitions");
    return new PatchSet(entries);
}, ONE_NODE_SIG);

/** Auxiliary rules the metagrammar entry references, added alongside it. */
const metagrammarRules: Record<string, Entry> = {
    metagrammar_definition: {
        doc: `One ''name ::= alt'' definition inside ''\\grammar{...}''.
.parent reader_macro`,
        def: seq(
            rule("name"),
            rule("blank"),
            lit("::="),
            rule("blank"),
            rule("metagrammar_alternative"),
        ),
        run: metagrammarDefinitionRun,
    },
    metagrammar_alternative: {
        doc: `Alternatives separated by ''|'' inside ''\\grammar{...}''.
.parent metagrammar_definition`,
        def: seq(
            rule("metagrammar_sequence"),
            rep(
                false,
                seq(
                    rule("blank"),
                    lit("|"),
                    rule("blank"),
                    rule("metagrammar_sequence"),
                ),
            ),
        ),
        run: metagrammarAlternativeRun,
    },
    metagrammar_sequence: {
        doc: `A sequence of postfix items inside ''\\grammar{...}''; blanks are inserted between items.
.parent metagrammar_alternative`,
        def: seq(
            rule("metagrammar_postfix"),
            rep(false, seq(rule("blank"), rule("metagrammar_postfix"))),
        ),
        run: metagrammarSequenceRun,
    },
    metagrammar_postfix: {
        doc: `A primary with ''?''/''*''/''+'' postfixes inside ''\\grammar{...}''.
.parent metagrammar_sequence`,
        def: seq(
            rule("metagrammar_primary"),
            rep(false, seq(rule("blank"), alt(lit("?"), lit("*"), lit("+")))),
        ),
        run: metagrammarPostfixRun,
    },
    metagrammar_primary: {
        doc: `A string literal, rule name, kw()/op()/lit()/rule() call, or grouped alternative inside ''\\grammar{...}''.
.parent metagrammar_postfix`,
        def: altFirst(
            seq(
                lit("("),
                rule("blank"),
                rule("metagrammar_alternative"),
                rule("blank"),
                lit(")"),
            ),
            seq(
                rule("name"),
                rule("blank"),
                lit("("),
                rule("blank"),
                alt(rule("string"), rule("name")),
                rule("blank"),
                lit(")"),
            ),
            rule("string"),
            seq(rule("name"), lookahead(false, seq(rule("blank"), lit("::=")))),
        ),
        run: metagrammarPrimaryRun,
    },
};

/**
 * The entry grammar.bk registers as the `\grammar` reader macro: braces are
 * part of this rule, definitions parse as CST, and the run handler builds the
 * PatchSet. Auxiliary rules ride along in `rules`.
 */
export const metagrammarEntry = {
    doc: `The ''\\grammar{...}'' reader macro: rule definitions as a ''PatchSet''.
''grammar() += \\grammar{ shout ::= kw("shout") ":" expr }'' adds the rules.
.parent reader_macro`,
    def: seq(
        ignored(lit("{")),
        rule("blank"),
        rule("metagrammar_definition"),
        rep(
            false,
            seq(
                rule("blank"),
                opt(lit(";")),
                rule("blank"),
                rule("metagrammar_definition"),
            ),
        ),
        rule("blank"),
        opt(lit(";")),
        rule("blank"),
        ignored(lit("}")),
    ),
    run: metagrammarRun,
    rules: metagrammarRules,
};

const registerReaderMacroBuiltin = new Builtin(
    function* (ctx, name, entryOrRule): TaskGen<any> {
        const target = currentModule(ctx);
        if (!target || typeof name !== "string" || !/^[^\d\W]\w*$/u.test(name))
            return yield* metagrammarError(
                ctx,
                `bad reader macro name ${String(name)}`,
            );
        // already registered? the alternative's head keyword says so
        const altDef: any = (target.grammar).some_reader_macro?.def;
        const taken = (altDef?.options ?? []).some((option: any) => {
            let head = option.items?.[0];
            while (head?.op === "ignored") head = head.child;
            return head?.op === "keyword" && head.options?.includes(name);
        });
        if (taken)
            return yield* handleError(
                ctx,
                new BTypeError("backolon.grammar.rule_exists", [`\\${name}`]),
            );
        const ops: PatchOp[] = [];
        let ruleName: string;
        if (typeof entryOrRule === "string") {
            ruleName = entryOrRule;
        } else {
            const entry = toEntry(entryOrRule);
            if (!entry) return yield* badEntry(ctx, entryOrRule);
            const { rules, ...rest } = entry as Entry & {
                rules?: Record<string, Entry>;
            };
            ruleName = `reader_macro_${name}`;
            ops.push({
                op: "addRule",
                name: ruleName,
                entry: withDefaultRun(rest as Entry),
            });
            for (const [auxName, auxEntry] of Object.entries(rules ?? {}))
                ops.push({
                    op: "addRule",
                    name: auxName,
                    entry: withDefaultRun(auxEntry),
                });
        }
        // Insert before the invalid-macro fallback (selected by its head,
        // the name rule) so altFirst tries registered macros first. The
        // alternative is ordinary grammar: \name, then the macro's own rule
        // decides what syntax follows.
        ops.push({
            op: "addAlt",
            rule: "some_reader_macro",
            body: seq(
                ignored(kw("keyword", name)),
                cut(2),
                rule(ruleName),
            ),
            target: { rule: "name" },
            where: "before",
        });
        yield* recordMany(ctx, target, ops);
        return ruleName;
    },
    {
        head: ["name", "entry"],
        tail: [],
        byName: {
            name: { kind: "normal" },
            entry: { kind: "normal" },
        },
    } as Signature<["name", "entry"], never, [], never>,
    `Register a TeX-style reader macro ''\\name ...'' in the current module.
The entry is a grammar entry (or combinator, or the name of an existing rule); its rule decides what syntax follows ''\\name'' and its run handler produces the value, like any other form. An entry may carry auxiliary rules in a ''rules'' record, added alongside it.
Registration is recorded as grammar patches, so other modules can use the macro by [[use]]ing this module.
.func register_reader_macro(name, entry)
..param {string} name - the macro name, without the backslash
..param {combinator | entry | string} entry - the macro's rule entry, or an existing rule's name
..returns {string} the name of the rule the macro dispatches to`,
);

/** The special object `grammar()` returns: members are rule handles. */
export class GrammarHandle extends Ref {
    override hasThis = true;
    override this_ = this;
    constructor(readonly target: Module) {
        super();
    }
    override *get(_ctx: Context): TaskGen<any> {
        return this;
    }
    override *set(ctx: Context, value: any): TaskGen<any> {
        // compound assignment writes back the handle __iadd__ returned
        if (value === this) return value;
        return yield* handleError(
            ctx,
            new BTypeError("backolon.grammar.not_a_patchset", [value]),
        );
    }
    /** Grammar() += patchset: add every rule in the set, atomically. */
    readonly __iadd__ = new Builtin(
        function* (this: GrammarHandle, ctx, form): TaskGen<any> {
            const value = yield* ctx.task.eval(form as CSTNode<any>, ctx, []);
            if (!(value instanceof PatchSet))
                return yield* handleError(
                    ctx,
                    new BTypeError("backolon.grammar.not_a_patchset", [value]),
                );
            yield* recordMany(
                ctx,
                this.target,
                Object.entries(value.entries).map(([name, entry]) => ({
                    op: "addRule" as const,
                    name,
                    entry,
                })),
            );
            return this;
        },
        {
            head: ["patchset"],
            tail: [],
            byName: { patchset: { kind: "macro" } },
        } as Signature<["patchset"], never, [], never>,
    );
    readonly __getattr__ = new Builtin(
        (_ctx: Context, name: any) => new RuleHandle(this.target, name),
        ONE_ARG_SIG,
    );
    readonly __setattr__ = new Builtin(
        function* (this: GrammarHandle, ctx, name: any, value): TaskGen<any> {
            // compound assignment writes back the handle __iadd__ returned
            if (
                value instanceof RuleHandle &&
                (value as RuleHandle).target === this.target &&
                (value as RuleHandle).name === name
            )
                return value;
            return yield* new RuleHandle(this.target, name).set(ctx, value);
        },
        {
            head: ["name", "value"],
            tail: [],
            byName: { name: { kind: "normal" }, value: { kind: "normal" } },
        } as Signature<["name", "value"], never, [], never>,
    );
    readonly __delattr__ = new Builtin(function* (
        this: GrammarHandle,
        ctx,
        name: any,
    ): TaskGen<any> {
        return yield* new RuleHandle(this.target, name).del(ctx);
    }, ONE_ARG_SIG);
}

const grammarBuiltin = new Builtin(
    function* (ctx, target): TaskGen<any> {
        const mod = target ?? currentModule(ctx);
        if (!(mod instanceof Module))
            return yield* handleError(
                ctx,
                new BTypeError("backolon.import.use_type", [target]),
            );
        return new GrammarHandle(mod);
    },
    {
        head: ["target"],
        tail: [],
        byName: { target: { kind: "normal", opt: true } },
    } as Signature<["target"], never, [], never>,
    `The grammar patch handle for a module.
Members are rule handles, and assignment on them records grammar patches.
Operations apply to the target's grammar immediately and are recorded for importers, who apply them with [[use]].
''grammar().foo = entry'' adds a rule, ''grammar().foo += alt'' adds an alternative, ''grammar().foo -= selector'' removes one, ''del grammar().foo'' removes the rule, ''grammar().foo.attrs = {...}'' replaces metadata.
.func grammar(module)
..param {Module} [module=current module] - the module whose grammar to patch; defaults to the calling module
..returns {GrammarHandle} the handle`,
);

const selectorBuiltin = (kind: "rule" | "kind" | "payload", doc: string) =>
    new Builtin(
        (_ctx: Context, value: any) => ({ [kind]: value }),
        ONE_ARG_SIG,
        doc,
    );

/** Every Nebula combinator factory, exposed as a module member. */
export const COMBINATORS = {
    lit,
    regex,
    kw,
    op,
    ignored,
    donate,
    adopt,
    rule,
    param,
    ambient,
    bind,
    seq,
    ssep,
    alt,
    no,
    altFirst,
    opt,
    rep,
    joined,
    if_,
    tag,
    cut,
    lookahead,
    nonempty,
    sameline,
    nothing,
    yes,
    try_,
    die,
} as const;

const combinatorDoc = (name: string) =>
    `The Nebula ''${name}'' combinator factory.
[Nebula documentation](https://r47onfire.github.io/nebula/functions/nebula.${name}.html)
.func ${name}(...)
..returns {combinator} the combinator`;

export const createGrammarModule = (vm: BackolonVM) =>
    moduleHelper(
        vm,
        "core:grammar",
        {
            grammar: grammarBuiltin,
            register_reader_macro: registerReaderMacroBuiltin,
            metagrammar: metagrammarEntry,
            ...COMBINATORS,
            rule_selector: selectorBuiltin(
                "rule",
                `Select the alternative whose head references the named rule.
.func rule_selector(name)
..param {string} name - the referenced rule
..returns {selector} the selector`,
            ),
            kind_selector: selectorBuiltin(
                "kind",
                `Select the alternative whose combinator operation is the given kind, such as ''"sequence"''.
.func kind_selector(kind)
..param {string} kind - the combinator operation name
..returns {selector} the selector`,
            ),
            payload_selector: selectorBuiltin(
                "payload",
                `Select the alternative whose head matches the given text (a literal, keyword option, or operator symbol).
.func payload_selector(text)
..param {string} text - the head text to match
..returns {selector} the selector`,
            ),
            before: new Builtin(
                (_ctx: Context, target: any, body: any) =>
                    new AnchoredAlt("before", target, body),
                {
                    head: ["selector", "alt"],
                    tail: [],
                    byName: {
                        selector: { kind: "normal" },
                        alt: { kind: "normal" },
                    },
                } as Signature<["selector", "alt"], never, [], never>,
                `Anchor an alternative addition before the selected alternative
''grammar().foo += before(selector, alt)''.
.func before(selector, alt)
..returns {anchored} pass to ''+='' on a rule handle`,
            ),
            after: new Builtin(
                (_ctx: Context, target: any, body: any) =>
                    new AnchoredAlt("after", target, body),
                {
                    head: ["selector", "alt"],
                    tail: [],
                    byName: {
                        selector: { kind: "normal" },
                        alt: { kind: "normal" },
                    },
                } as Signature<["selector", "alt"], never, [], never>,
                `Anchor an alternative addition after the selected alternative.
''grammar().foo += after(selector, alt)''.
.func after(selector, alt)
..returns {anchored} pass to ''+='' on a rule handle`,
            ),
        },
        {
            ...Object.fromEntries(
                Object.keys(COMBINATORS).map((name) => [
                    name,
                    combinatorDoc(name),
                ]),
            ),
            metagrammar: `The entry registered as the ''\\grammar{...}'' reader macro.
Its rule parses rule definitions and its run handler builds a ''PatchSet''; auxiliary metagrammar rules ride along in its ''rules'' record.
.value {entry}`,
        },
        grammarCST,
    );

// BUNDLE is declared in core/builtins.ts (and provided by build script)
let cachedGrammarCST: CSTNode<any> | undefined;
const grammarCST: () => CSTNode<any> =
    typeof BUNDLE !== "undefined" && BUNDLE
        ? (grammarAst as () => CSTNode<any>)
        : () =>
              (cachedGrammarCST ??= condenseCST(
                  parseToCST(
                      readFileSync(grammarAst as unknown as string, "utf8"),
                      new URL("core:grammar/grammar.bk"),
                      0,
                      "exprs",
                      backolonGrammar,
                      "exprs",
                  ),
              ));

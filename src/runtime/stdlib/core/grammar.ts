import {
    adopt,
    alt,
    altFirst,
    ambient,
    bind,
    CSTNode,
    cut,
    describeCombinator,
    die,
    donate,
    if_,
    ignored,
    joined,
    kw,
    lit,
    lookahead,
    metagrammar,
    metagrammarCSTToCombinator,
    MetagrammarError,
    no,
    nonempty,
    nothing,
    op,
    opt,
    param,
    parseCombinator,
    parseToCST,
    PathologicalError,
    regex,
    renameGrammar,
    rep,
    rule,
    sameline,
    seq,
    Span,
    ssep,
    tag,
    try_,
    yes,
    type AltSelector,
    type GrammarCombinator,
    type GrammarEntry,
} from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { isArray, last } from "lib0/array";
import { stringify } from "lib0/json";
import { keys } from "lib0/object";
import {
    BSyntaxError,
    BTypeError,
    RuntimeError,
    ValueError,
} from "../../../errors/classes";
import { StackEntryKind } from "../../../errors/compress";
import {
    Builtin,
    CST_ENV_SIG,
    NO_ARGS_SIG,
    ONE_ARG_SIG,
    ONE_NODE_SIG,
    Signature,
} from "../../../obj/builtin_function";
import { Ref } from "../../../obj/ref";
import { TailCall } from "../../../obj/wrapper";
import { objectEntries, prototypeDefaults } from "../../../utils";
import { stringValue } from "../../builtins/grammar_handlers";
import type { BackolonGrammarHooks } from "../../builtins/hooks";
import type { Context } from "../../context";
import { currentModule, Module } from "../../modules/module";
import { applyGrammarPatches, type PatchOp } from "../../modules/patch";
import { handleError } from "../../trycatch";
import type { BackolonVM, TaskGen } from "../../vm";
import { bkBody, type BkBody } from "../bkBody";
import { moduleHelper } from "../moduleHelper";
// @ts-expect-error
import * as grammarBk from "./grammar.bk";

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
 *
 * Parsing without evaluating: `parse(source, rule)` parses a whole string with
 * the current module's grammar starting at a rule and returns the condensed
 * CST, raising SyntaxError on bad input. `Grammar` is an explicitly constructed
 * grammar isolated from every module's: construct it empty or from an entry
 * record, patch it through `.rules` (same operations, nothing recorded), and
 * parse with `.parse(source, rule)`. `describe_combinator(combinator)` renders
 * a combinator in canonical metagrammar syntax, which `parse_combinator` parses
 * back.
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

/**
 * What a rule handle patches: a module's grammar (recorded for importers) or an
 * isolated {@link IsolatedGrammar} (recorded nowhere).
 */
interface GrammarTarget {
    grammar: Record<string, Entry>;
    /** Apply patch operations atomically, throwing a Backolon error. */
    applyPatches(ops: PatchOp[]): void;
}

/** The patch target for a module: apply now, record for `use`rs. */
const moduleTarget = (mod: Module): GrammarTarget => ({
    get grammar() {
        return mod.grammar as Record<string, Entry>;
    },
    applyPatches(ops) {
        const grammar = applyGrammarPatches(mod.grammar, ops);
        mod.patches.push(...ops);
        mod.grammar = grammar;
        mod.memo = {};
    },
});

/** Apply a patch to the target, surfacing failures as Backolon errors. */
function* record(
    ctx: Context,
    target: GrammarTarget,
    op: PatchOp,
): TaskGen<any> {
    try {
        target.applyPatches([op]);
    } catch (e: any) {
        return yield* handleError(ctx, e);
    }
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
    declare hasThis: true;
    static {
        prototypeDefaults(this, {
            hasThis: true,
        });
    }
    override get this_() {
        return this;
    }
    constructor(
        readonly target: GrammarTarget,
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
            entry: withDefaultRun(entry),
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
        return this.target.grammar[this.name];
    }
    declare __iadd__: Builtin<any, any>;
    declare __isub__: Builtin<any, any>;
    declare __getattr__: Builtin<any, any>;
    declare __setattr__: Builtin<any, any>;
    /** OverrideAlt: replace the selected alternative. */
    declare replace: Builtin<any, any>;
    /** OverrideRule: replace the whole entry. */
    declare override: Builtin<any, any>;
    /** InsertAbove: new rule above this one in the reference chain. */
    declare insert_above: Builtin<any, any>;
    static {
        prototypeDefaults(this, {
            __iadd__: new Builtin(
                function* (this: RuleHandle, ctx, value): TaskGen<any> {
                    const anchored =
                        value instanceof AnchoredAlt ? value : undefined;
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
                    byName: { alt: { kind: "normal" } },
                } as Signature<["alt"], never, [], never>,
            ),
            __isub__: new Builtin(
                function* (this: RuleHandle, ctx, selector): TaskGen<any> {
                    yield* record(ctx, this.target, {
                        op: "removeAlt",
                        rule: this.name,
                        target: selector as AltSelector,
                    });
                    return this;
                },
                {
                    head: ["selector"],
                    tail: [],
                    byName: { selector: { kind: "normal" } },
                } as Signature<["selector"], never, [], never>,
            ),
            __getattr__: new Builtin(function (
                this: RuleHandle,
                ctx: Context,
                name: any,
            ) {
                if (name === "entry") return this.entry;
                if (name === "attrs") {
                    const { def, params, ...attrs } = this.entry ?? {};
                    return attrs;
                }
                if (name === "name") return this.name;
                return handleError(
                    ctx,
                    new BTypeError("backolon.eval.no_attribute", [this, name]),
                );
            }, ONE_ARG_SIG),
            __setattr__: new Builtin(
                function* (
                    this: RuleHandle,
                    ctx,
                    name: any,
                    value: any,
                ): TaskGen<any> {
                    if (name !== "attrs")
                        return yield* handleError(
                            ctx,
                            new BTypeError("backolon.eval.no_attribute", [
                                this,
                                name,
                            ]),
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
                    byName: {
                        name: { kind: "normal" },
                        value: { kind: "normal" },
                    },
                } as Signature<["name", "value"], never, [], never>,
            ),
            replace: new Builtin(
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
            ),
            override: new Builtin(
                function* (this: RuleHandle, ctx, value): TaskGen<any> {
                    const entry = toEntry(value);
                    if (!entry) return yield* badEntry(ctx, value);
                    yield* record(ctx, this.target, {
                        op: "overrideRule",
                        name: this.name,
                        entry: withDefaultRun(entry),
                    });
                    return this;
                },
                ONE_ARG_SIG,
                `Replace this rule's entry outright.
    .func override(entry)
    ..param {combinator | entry} entry - the new definition
    ..returns {RuleHandle} this handle`,
            ),
            insert_above: new Builtin(
                function* (
                    this: RuleHandle,
                    ctx,
                    name: any,
                    value,
                ): TaskGen<any> {
                    const entry = toEntry(value);
                    if (!entry) return yield* badEntry(ctx, value);
                    yield* record(ctx, this.target, {
                        op: "insertAbove",
                        above: this.name,
                        name,
                        entry: withDefaultRun(entry),
                    });
                    return new RuleHandle(this.target, name);
                },
                {
                    head: ["name", "entry"],
                    tail: [],
                    byName: {
                        name: { kind: "normal" },
                        entry: { kind: "normal" },
                    },
                } as Signature<["name", "entry"], never, [], never>,
                `Define a new rule directly above this one: references to this rule elsewhere are rewritten to the new rule, whose definition should reach this rule as its fallback.
    .func insert_above(name, entry)
    ..param {string} name - the new rule's name
    ..param {combinator | entry} entry - its definition
    ..returns {RuleHandle} a handle to the new rule`,
            ),
        });
    }
}

/** Record several patches atomically: validate all, then record all. */
function* recordMany(
    ctx: Context,
    target: GrammarTarget,
    ops: PatchOp[],
): TaskGen<any> {
    try {
        target.applyPatches(ops);
    } catch (e: any) {
        return yield* handleError(ctx, e);
    }
    return null;
}

/**
 * Default run for an entry with none: value of the last named child, forwarded
 * as a tail call so a chain of forwarding forms trampolines in Task.eval
 * instead of nesting. The context carries the grammar mode, so the child
 * dispatches through the same grammar.
 */
const defaultRun = new Builtin(function* (
    ctx: Context,
    node: any,
): TaskGen<any> {
    const c = (node.children ?? []).filter((c: any) => c.type !== null);
    return c.length ? new TailCall(last(c), ctx.scope, ctx) : null;
}, ONE_NODE_SIG);
const withDefaultRun = (entry: Entry): Entry =>
    entry.run ? entry : { ...entry, run: defaultRun };

const registerReaderMacroBuiltin = new Builtin(
    function* (ctx, name, entryOrRule): TaskGen<any> {
        const mod = currentModule(ctx);
        const target = mod && moduleTarget(mod);
        if (!target || typeof name !== "string" || !/^[^\d\W]\w*$/u.test(name))
            return yield* handleError(
                ctx,
                new BTypeError("backolon.grammar.bad_reader_macro_name", [
                    String(name),
                ]),
            );
        // already registered? the alternative's head keyword says so
        const altDef: any = target.grammar.some_reader_macro?.def;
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
            ruleName = `reader_macro_${name}`;
            ops.push({
                op: "addRule",
                name: ruleName,
                entry: withDefaultRun(entry),
            });
        }
        // Insert before the invalid-macro fallback (the die alternative) so altFirst tries registered macros first. The
        // alternative is ordinary grammar: \name, then the macro's own rule
        // decides what syntax follows.
        ops.push({
            op: "addAlt",
            rule: "some_reader_macro",
            body: seq(ignored(kw("keyword", name)), cut(2), rule(ruleName)),
            target: { kind: "die" },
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
    `Register a TeX-style reader macro ''\\\\name ...'' in the current module.
The entry is a grammar entry (or combinator, or the name of an existing rule); its rule decides what syntax follows ''\\name'' and its run handler produces the value, like any other form. Auxiliary rules the entry references are installed first with ''grammar()'' patches, then the macro is registered.
Registration is recorded as grammar patches, so other modules can use the macro by [[use]]ing this module.
.func register_reader_macro(name, entry)
..param {string} name - the macro name, without the backslash
..param {combinator | entry | string} entry - the macro's rule entry, or an existing rule's name
..returns {string} the name of the rule the macro dispatches to`,
);

/** The special object `grammar()` returns: members are rule handles. */
export class GrammarHandle extends Ref {
    declare hasThis: true;
    override get this_() {
        return this;
    }
    constructor(readonly target: GrammarTarget) {
        super();
    }
    override *get(_ctx: Context): TaskGen<any> {
        return this;
    }
    override *set(ctx: Context, value: any): TaskGen<any> {
        if (value === this) return value;
        return yield* handleError(
            ctx,
            new BTypeError("backolon.grammar.not_an_entry", [value]),
        );
    }
    declare __getattr__: Builtin<any, any>;
    declare __setattr__: Builtin<any, any>;
    declare __delattr__: Builtin<any, any>;
    declare __getitem__: Builtin<any, any>;
    declare __setitem__: Builtin<any, any>;
    declare __delitem__: Builtin<any, any>;
    static {
        prototypeDefaults(this, {
            hasThis: true,
            __getattr__: new Builtin(function (
                this: GrammarHandle,
                _ctx: Context,
                name: any,
            ) {
                return new RuleHandle(this.target, name);
            }, ONE_ARG_SIG),
            __setattr__: new Builtin(
                function* (
                    this: GrammarHandle,
                    ctx,
                    name: any,
                    value,
                ): TaskGen<any> {
                    // compound assignment writes back the handle __iadd__ returned
                    if (
                        value instanceof RuleHandle &&
                        (value as RuleHandle).target === this.target &&
                        (value as RuleHandle).name === name
                    )
                        return value;
                    return yield* new RuleHandle(this.target, name).set(
                        ctx,
                        value,
                    );
                },
                {
                    head: ["name", "value"],
                    tail: [],
                    byName: {
                        name: { kind: "normal" },
                        value: { kind: "normal" },
                    },
                } as Signature<["name", "value"], never, [], never>,
            ),
            __delattr__: new Builtin(function* (
                this: GrammarHandle,
                ctx,
                name: any,
            ): TaskGen<any> {
                return yield* new RuleHandle(this.target, name).del(ctx);
            }, ONE_ARG_SIG),
        });
        // computed access by name, for attaching handlers in a loop:
        // rules.(name).override(...)
        prototypeDefaults(this, {
            __getitem__: this.prototype.__getattr__,
            __setitem__: this.prototype.__setattr__,
            __delitem__: this.prototype.__delattr__,
        });
    }
}

const grammarBuiltin = new Builtin(
    function* (ctx, target): TaskGen<any> {
        const mod = target ?? currentModule(ctx);
        if (!(mod instanceof Module))
            return yield* handleError(
                ctx,
                new BTypeError("backolon.import.use_type", [target]),
            );
        return new GrammarHandle(moduleTarget(mod));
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

/**
 * Every Nebula combinator factory, exposed as a module member.
 *
 * Regex() is special since it has to process the regex, and it would crash if
 * called with null/undefined, so it is wrapped with some error checking.
 */
export const COMBINATORS = {
    lit,
    regex: new Builtin(
        function* (ctx, pattern): TaskGen<any> {
            if (!(pattern instanceof RegExp))
                return yield* handleError(
                    ctx,
                    new BTypeError("backolon.grammar.bad_regex", [pattern]),
                );
            return regex(pattern);
        },
        {
            head: ["pattern"],
            tail: [],
            byName: { pattern: { kind: "normal" } },
        } as Signature<["pattern"], never, [], never>,
    ),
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

/**
 * Run handler shared by every spread metagrammar rule: convert the rule's CST
 * subtree into the combinator it describes. Host strings are Backolon strings,
 * so they are evaluated first (in the caller's environment) and handed to the
 * converter by node: interpolation works, as in `lit("a\\(1 + 1)b")`, and
 * escapes are Backolon's.
 */
const metagrammarRun = new Builtin(function* (
    ctx: Context,
    node: any,
): TaskGen<any> {
    const strings = new Map<CSTNode<any>, string>();
    const found: CSTNode<any>[] = [];
    const collect = (n: CSTNode<any>): void => {
        if (n.type === "i_string" || n.type === "r_string") {
            // do not descend: strings inside an interpolation are
            // evaluated with the outer string
            found.push(n);
            return;
        }
        n.children.forEach(collect);
    };
    collect(node);
    for (const stringNode of found)
        strings.set(stringNode, yield* stringValue(ctx, stringNode));
    try {
        return metagrammarCSTToCombinator(node, {
            stringValue: (n) => strings.get(n),
        });
    } catch (e) {
        if (e instanceof MetagrammarError)
            return yield* handleError(
                ctx,
                new ValueError(
                    "backolon.grammar.bad_rule",
                    [e.message],
                    undefined,
                    [],
                    { cause: e },
                ),
            );
        throw e;
    }
}, ONE_NODE_SIG);

/** First error-recovery node in a condensed CST, if any. */
const findBad = (node: CSTNode<any>): CSTNode<any> | undefined => {
    if (node.type === "BAD" || node.errorExpected !== undefined) return node;
    for (const child of node.children) {
        const bad = findBad(child);
        if (bad) return bad;
    }
    return undefined;
};

/**
 * Parse `source` as a whole with `grammar`, starting at `ruleName`, and return
 * the condensed CST. A syntax error (an error-recovery node, or trailing text
 * the rule did not consume) raises SyntaxError instead of returning a tree
 * containing BAD nodes, with a syntax traceback frame at the offending span so
 * formatters can point into the text. The memo is fresh every call: memo keys
 * carry positions, not the text, so a memo is only reusable for the same
 * source. Each call also gets a fresh grammar:N filename, so the malformed text
 * can be pointed to in tracebacks.
 */
function* parseWith(
    ctx: Context,
    grammar: Record<string, Entry>,
    source: any,
    ruleName: any,
): TaskGen<any> {
    if (typeof source !== "string" || typeof ruleName !== "string")
        return yield* handleError(
            ctx,
            new BTypeError("backolon.grammar.bad_rule", [
                "parse needs a source string and a rule name",
            ]),
        );
    if (!grammar[ruleName])
        return yield* handleError(
            ctx,
            new RuntimeError("backolon.grammar.no_such_rule", [ruleName]),
        );
    const filename = ctx.task.vm.registerAnonymousSource("grammar", source);
    const positionAt = (offset: number) => {
        const before = source.slice(0, offset);
        const line = before.split("\n").length - 1;
        return { line, col: offset - (before.lastIndexOf("\n") + 1) };
    };
    const pointSpan = (offset: number) => {
        const { line, col } = positionAt(offset);
        return new Span(filename, offset, offset, line, col, line, col);
    };
    const syntaxError = (bad: CSTNode<any>, trailing?: string) => {
        // A recovery node can span everything consumed before the failure
        // (a whole Knight program, say); pointing at its first line would
        // point at the start of the input, so a multi-line span frames
        // its end, where parsing actually got stuck. At end of input that
        // end is often a blank line after a trailing newline, so frame
        // the end of the last non-whitespace text instead.
        const { span } = bad;
        const trimmedEnd = source.trimEnd().length;
        const atEof = trailing === undefined && span.end >= trimmedEnd;
        const frame = atEof
            ? pointSpan(trimmedEnd)
            : span.endLine === span.startLine
              ? span
              : pointSpan(span.end);
        let expected: string | undefined;
        if (bad.errorExpected && bad.errorExpected.op !== "die") {
            try {
                expected = describeCombinator(bad.errorExpected);
            } catch {
                expected = undefined;
            }
        }
        const error =
            bad.errorExpected?.op === "die"
                ? new BSyntaxError("backolon.syntax.fatal", [
                      (bad.errorExpected as any).message,
                      bad,
                  ])
                : trailing !== undefined
                  ? new BSyntaxError("backolon.syntax.trailing", [
                        trailing,
                        bad,
                    ])
                  : atEof
                    ? new BSyntaxError("backolon.syntax.unexpected_eof", [
                          expected ?? "more input",
                          bad,
                      ])
                    : expected !== undefined
                      ? new BSyntaxError("backolon.syntax.expected", [
                            expected,
                            bad,
                        ])
                      : new BSyntaxError("backolon.syntax.unparsed", [bad]);
        return handleError(
            ctx.addTraceback(ruleName, frame, StackEntryKind.SYNTAX),
            error,
        );
    };
    let form: CSTNode<any>;
    try {
        form = condenseCST(
            parseToCST(
                source,
                filename,
                0,
                ruleName,
                grammar as any,
                ruleName,
                "BAD",
                {},
            ),
        );
    } catch (e: any) {
        const missing = /^unknown named rule (\S+) at /.exec(e?.message ?? "");
        if (missing)
            return yield* handleError(
                ctx,
                new RuntimeError("backolon.grammar.no_such_rule", [
                    missing[1]!,
                ]),
            );
        if (e instanceof PathologicalError)
            return yield* handleError(
                ctx.addTraceback(ruleName, e.span, StackEntryKind.SYNTAX),
                new BSyntaxError(
                    "backolon.syntax.fatal",
                    [
                        e.message,
                        new CSTNode(
                            e.span,
                            "BAD",
                            [],
                            false,
                            null,
                            source.slice(e.span.begin, e.span.end),
                        ),
                    ],
                    undefined,
                    [],
                    { cause: e },
                ),
            );
        throw e;
    }
    // Trailing text first: where parsing stopped is a better pointer
    // than a recovery node spanning the consumed prefix before it.
    // Whitespace alone after the form is not trailing text.
    const tail = source.slice(form.span.end);
    const tailText = tail.trim();
    if (tailText) {
        const begin = form.span.end + (tail.length - tail.trimStart().length);
        const end = source.trimEnd().length;
        const start = positionAt(begin);
        const finish = positionAt(end);
        const found =
            tailText.length > 40 ? tailText.slice(0, 37) + "..." : tailText;
        return yield* syntaxError(
            new CSTNode(
                new Span(
                    filename,
                    begin,
                    end,
                    start.line,
                    start.col,
                    finish.line,
                    finish.col,
                ),
                "BAD",
                [],
                false,
                null,
                source.slice(begin, end),
            ),
            stringify(found),
        );
    }
    const bad = findBad(form);
    return bad ? yield* syntaxError(bad) : form;
}

const parseSig = {
    head: ["source", "rule"],
    tail: [],
    byName: {
        source: { kind: "normal" },
        rule: { kind: "normal", opt: true },
    },
} as Signature<["source", "rule"], never, [], never>;

/**
 * An explicitly constructed grammar, isolated from every module's grammar: it
 * starts with only the entries it is given (none by default), patching it
 * through `.rules` records nothing and affects no module, and `.parse` parses
 * with it alone. This is for embedding a sub-language (a Knight interpreter,
 * say) whose syntax must not leak into the host program.
 */
export class IsolatedGrammar implements GrammarTarget {
    grammar: Record<string, Entry> = {};
    /** Rule handles for this grammar, same operations as `grammar()`. */
    readonly rules = new GrammarHandle(this);
    constructor(entries?: Record<string, any> | null) {
        if (entries == null) return;
        if (typeof entries !== "object" || isArray(entries))
            throw new BTypeError("backolon.grammar.not_an_entry", [entries]);
        for (const [name, value] of objectEntries(entries)) {
            const entry = toEntry(value);
            if (!entry)
                throw new BTypeError("backolon.grammar.not_an_entry", [value]);
            this.grammar[name] = withDefaultRun(entry);
        }
    }
    applyPatches(ops: PatchOp[]): void {
        this.grammar = applyGrammarPatches(this.grammar as any, ops) as Record<
            string,
            Entry
        >;
    }
    declare parse: Builtin<any, any>;
    declare eval: Builtin<any, any>;
    declare tail_eval: Builtin<any, any>;
    declare __repr__: Builtin<any, any>;
    static {
        prototypeDefaults(this, {
            parse: new Builtin(
                function* (
                    this: IsolatedGrammar,
                    ctx: Context,
                    source: any,
                    ruleName: any,
                ): TaskGen<any> {
                    if (ruleName === undefined)
                        return yield* handleError(
                            ctx,
                            new BTypeError("backolon.grammar.bad_rule", [
                                "parse needs a rule name",
                            ]),
                        );
                    return yield* parseWith(
                        ctx,
                        this.grammar,
                        source,
                        ruleName,
                    );
                },
                parseSig,
                `Parse source text with this grammar alone, starting at the named rule, and return the condensed CST (''type''/''children''/''text''/''span'' nodes, ignored text dropped). The whole string must parse; a syntax error raises SyntaxError.
    .func parse(source, rule)
    ..param {string} source - the text to parse
    ..param {string} rule - the rule to start at
    ..returns {CSTNode} the condensed parse tree`,
            ),
            eval: new Builtin(
                function* (
                    this: IsolatedGrammar,
                    ctx: Context,
                    cst: any,
                    env: any,
                ): TaskGen<any> {
                    if (!(cst instanceof CSTNode))
                        return yield* handleError(
                            ctx,
                            new BTypeError("backolon.eval.not_a_cst_node", [
                                cst,
                            ]),
                        );
                    // enter this grammar's mode: forms dispatch through
                    // its rules, handlers see env as ctx.env; a handler
                    // is Backolon code and jumps back in with
                    // ctx.eval/ctx.tail_eval
                    return yield* ctx.task.eval(
                        cst,
                        ctx.setMode({
                            owner: this,
                            env: env === undefined ? {} : env,
                        }),
                        [],
                    );
                },
                CST_ENV_SIG,
                `Evaluate a CST (from [[parse]]) with this grammar: each node's type dispatches to that rule's run handler, ''run: fn(node, ctx) ... end'', through the ordinary evaluation machinery (tracebacks point into the parsed text, yield and audit hooks work). The handler's ctx carries this grammar and the env value (''ctx.env'', ''ctx.grammar'', ''ctx.rules''); a handler is Backolon code, and it evaluates a child node by jumping back in with ''ctx.eval(child)'', or forwards it in tail position with ''ctx.tail_eval(child)'' so tail recursion trampolines. One-argument handlers ''fn(node)'' work as before, and a rule with no run handler evaluates to its last named child. The same ctx shape is handed to a module grammar extension's run handlers, with ctx.env the lexical environment the form was evaluated in.
    .func eval(cst, env)
    ..param {CSTNode} cst - the tree to evaluate
    ..param {any} [env] - the environment value handlers see as ctx.env; a fresh empty record if omitted, so pass one to keep state (variables) across evaluations
    ..returns {any} the value the handlers produce`,
            ),
            tail_eval: new Builtin(
                function (
                    this: IsolatedGrammar,
                    ctx: Context,
                    cst: any,
                    env: any,
                ) {
                    // a forwarding value for Task.eval's trampoline: only
                    // meaningful returned from a run handler (or a function
                    // it tail-calls), where it evaluates cst in this
                    // grammar without nesting an eval per link
                    return new TailCall(
                        cst,
                        ctx.scope,
                        ctx.setMode({
                            owner: this,
                            env: env === undefined ? {} : env,
                        }),
                    );
                },
                CST_ENV_SIG,
                `Forward a CST for evaluation in this grammar, in tail position, entering it from ordinary Backolon code: return it from a function and the evaluation trampolines instead of nesting. Inside a run handler, prefer ''ctx.tail_eval(child)'', which keeps the current environment; this form starts from the given env, as in [[eval]].
    .func tail_eval(cst, env)
    ..param {CSTNode} cst - the tree to evaluate
    ..param {any} [env] - the environment value handlers see as ctx.env; a fresh empty record if omitted
    ..returns {any} a forwarding value; return it, do not inspect it`,
            ),
            __repr__: new Builtin(function* (this: IsolatedGrammar) {
                const names = keys(this.grammar);
                return `<grammar${names.length ? " " + names.join(", ") : ""}>`;
            }, NO_ARGS_SIG),
        });
    }
}

const parseBuiltin = new Builtin(
    function* (ctx: Context, source: any, ruleName: any): TaskGen<any> {
        const mod = currentModule(ctx);
        if (!mod)
            return yield* handleError(
                ctx,
                new BTypeError("backolon.import.use_type", [undefined]),
            );
        return yield* parseWith(
            ctx,
            mod.grammar as Record<string, Entry>,
            source,
            ruleName ?? "exprs",
        );
    },
    parseSig,
    `Parse source text with the current module's grammar, starting at the named rule (''exprs'' by default), and return the condensed CST (''type''/''children''/''text''/''span'' nodes, ignored text dropped). The whole string must parse; a syntax error raises SyntaxError. For a grammar isolated from the module's, construct [[Grammar]] and use its ''parse''.
.func parse(source, rule)
..param {string} source - the text to parse
..param {string} [rule="exprs"] - the rule to start at
..returns {CSTNode} the condensed parse tree`,
);

const describeCombinatorBuiltin = new Builtin(
    function* (ctx: Context, combinator: any): TaskGen<any> {
        if (!isCombinator(combinator))
            return yield* handleError(
                ctx,
                new BTypeError("backolon.grammar.not_an_entry", [combinator]),
            );
        try {
            return describeCombinator(combinator);
        } catch (e: any) {
            return yield* handleError(
                ctx,
                new ValueError("backolon.grammar.bad_rule", [e.message]),
            );
        }
    },
    ONE_ARG_SIG,
    `Render a combinator in canonical metagrammar syntax: every flag shown, children parenthesized, so [[parse_combinator]] of the result is an equivalent combinator.
.func describe_combinator(combinator)
..param {combinator} combinator - the combinator to render
..returns {string} canonical metagrammar syntax`,
);

const parseCombinatorBuiltin = new Builtin(
    function* (ctx: Context, source: any): TaskGen<any> {
        if (typeof source !== "string")
            return yield* handleError(
                ctx,
                new BTypeError("backolon.grammar.bad_rule", [
                    "parse_combinator needs a string",
                ]),
            );
        try {
            return parseCombinator(source);
        } catch (e) {
            if (e instanceof MetagrammarError)
                return yield* handleError(
                    ctx,
                    new ValueError("backolon.grammar.bad_rule", [e.message]),
                );
            throw e;
        }
    },
    {
        head: ["source"],
        tail: [],
        byName: { source: { kind: "normal" } },
    } as Signature<["source"], never, [], never>,
    `Parse one combinator from metagrammar syntax, as in \\rule{...} but from a string.
.func parse_combinator(source)
..param {string} source - metagrammar syntax for one combinator
..returns {combinator} the combinator`,
);

/**
 * The metagrammar, renamed with an `mg_` prefix and spread as recorded grammar
 * patches: importing core:grammar records them, use()ing it installs them (with
 * the \rule reader macro grammar.bk registers). References to host rules
 * (blank, blank_required, name, string) are untouched by the rename and resolve
 * against Backolon's grammar.
 */
const metagrammarPatches = (): PatchOp[] => {
    const renamed = renameGrammar(metagrammar, (name) => "mg_" + name);
    const own = new Set(keys(metagrammar));
    return Object.entries(renamed).map(([name, entry]) => ({
        op: "addRule" as const,
        name,
        entry: {
            def: entry.def as any,
            doc: entry.doc.replace(/\.parent (\w+)/, (_m, parent) =>
                own.has(parent) ? ".parent mg_" + parent : ".parent " + parent,
            ),
            run: metagrammarRun,
        },
    }));
};

export const createGrammarModule = (vm: BackolonVM) => {
    const mod = moduleHelper(
        vm,
        "core:grammar",
        {
            grammar: grammarBuiltin,
            Grammar: IsolatedGrammar,
            parse: parseBuiltin,
            describe_combinator: describeCombinatorBuiltin,
            register_reader_macro: registerReaderMacroBuiltin,
            parse_combinator: parseCombinatorBuiltin,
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
            Grammar: `An explicitly constructed grammar, isolated from every module's grammar, for embedding a sub-language whose syntax must not leak into the host program.
''Grammar::()'' starts empty; ''Grammar::([name: entry, ...])'' starts with those rules (combinators or entry records). It does not start from Backolon's grammar: rules it references must be defined in it.
Patch it through ''.rules'', with the same operations as [[grammar]] (''kg.rules.k_expr = \\\\rule{...}'', ''+='', ''del'', ...); nothing is recorded and no module is affected. ''kg.parse(source, rule)'' parses with it alone and returns the condensed CST. ''kg.eval(cst, env)'' evaluates a tree with it: a rule entry ''[def: ..., run: fn(node, ctx) ... end]'' handles its node type, with env as ''ctx.env''; a handler evaluates children by jumping back in with ''ctx.eval(child)'' (or ''ctx.tail_eval'' in tail position), and a rule with no handler evaluates to its last named child.
Note ''\\\\rule{...}'' juxtaposition inserts ''blank'' rule references between items, so a grammar whose rules are written that way defines its own ''blank'' rule (its whitespace/comments); parenthesized sequences are exact and insert nothing.
.class
..param {record} [entries] - initial rules, name to combinator or entry`,
            ...Object.fromEntries(
                keys(COMBINATORS).map((name) => [name, combinatorDoc(name)]),
            ),
        },
        grammarCST,
    );
    const ops = metagrammarPatches();
    mod.grammar = applyGrammarPatches(mod.grammar, ops);
    mod.patches.push(...ops);
    mod.memo = {};
    return mod;
};

const grammarCST: BkBody =
    typeof grammarBk.default !== "string"
        ? [grammarBk.ast, grammarBk.source]
        : bkBody(grammarBk.default, "core:grammar");

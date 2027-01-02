import { issubclass } from "@r47onfire/game-math";
import { CSTNode, traverseCST } from "@r47onfire/nebula";
import { isArray, last } from "lib0/array";
import { abs } from "lib0/math";
import { StackEntryKind } from "../../errors";
import {
    BaseBackolonError,
    BSyntaxError,
    BTypeError,
} from "../../errors/classes";
import {
    Builtin,
    NO_ARGS_SIG,
    ONE_ARG_OPT_SIG,
    Signature,
    type ParamKind,
    type SignatureParam,
} from "../../obj/builtin_function";
import { Ellipsis, NotImplemented } from "../../obj/no_truth_value";
import {
    bool,
    compare,
    identifierKey,
    length,
    nodeToRef,
    None,
    NoneWrapper,
    runBinaryMethod,
    type ComparisonOp,
    type WrapperClass,
} from "../../obj/protocol";
import { AttrRef, ItemRef, NameRef, Ref } from "../../obj/ref";
import { LetWrapper, RefWrapper, TailCall } from "../../obj/wrapper";
import {
    instanceofBypassingSymbolHasInstance,
    objectEntries,
    objectValues,
    type Identifier,
} from "../../utils";
import { Block, BLOCK_SIG, formValue, makeValueForm } from "../block";
import { callValue, constructValue } from "../call";
import type { Context } from "../context";
import { bareNameOf, OPTIONS_KEY } from "../doargs";
import { Env, gensym } from "../env";
import { getIterator, iterateAll, lazyIterate, nextItem } from "../iterate";
import { Lambda, THIS_KEY } from "../lambda";
import { currentModule, LazyBuiltinModule } from "../modules/module";
import { ControlExtent, ControlToken, Signal } from "../signal";
import {
    exitControl,
    Handled,
    handleError,
    runThrownHandler,
    type TryCatchHandler,
} from "../trycatch";
import type { TaskGen } from "../vm";
import {
    assignOrDestructure,
    captureTarget,
    destructure,
    readCaptured,
    writeCaptured,
    type CapturedTarget,
} from "./destructure";
import { BackolonGrammarHooks } from "./hooks";

function* forceToCSTNode(ctx: Context, node: any): TaskGen<CSTNode<any>> {
    while (!(node instanceof CSTNode)) {
        node = yield* handleError(
            ctx,
            new BTypeError("backolon.eval.not_a_cst_node"),
        );
    }
    return node;
}

/**
 * The signature every run handler is called with: one argument, the form being
 * evaluated, delivered unevaluated -- a run handler IS the evaluation of its
 * form, so the form cannot be evaluated first.
 */
const FORM_SIG: Signature<["node"], never, [], never> = {
    byName: { node: { kind: "normal" } },
    head: ["node"],
    tail: [],
};

/**
 * Build a run handler from its implementation. The implementation receives the
 * form as a CSTNode; the call machinery delivers arguments as unknown values,
 * so the narrowing to a node happens here, once.
 */
export const makeFormFunc = (
    impl: (ctx: Context, node: CSTNode<any>) => TaskGen<any>,
): BackolonGrammarHooks["run"] =>
    new Builtin<Signature<["node"], never, [], never>, any>(function* (
        ctx,
        node,
    ) {
        return yield* impl(ctx, yield* forceToCSTNode(ctx, node));
    }, FORM_SIG);

/**
 * The text a leaf form wraps: a name's identifier, a number's digits, a string
 * part's characters. Some forms wrap the leaf in further single-child forms (a
 * `number` wraps its `dec`, which wraps the digits), so this descends the
 * first-child chain to the first node that carries text.
 */
export const leafText = (node: CSTNode<any>): string => {
    let n = node;
    while (n.text === null && n.children?.length) n = n.children[0]!;
    return n.text!;
};

/**
 * The member name a this/super form denotes (`@x`, `@.x`, `^x`), or undefined
 * for the bare and computed-key forms, which name no member statically.
 */
const memberNameOf = (node: CSTNode<any>): string | undefined => {
    const children = node.children ?? [];
    if (children[0]?.type === "name") return leafText(children[0]);
    if (children[0]?.type === "option" && children[1]?.type === "name")
        return leafText(children[1]);
    return undefined;
};

/**
 * The key a `kw` item's left-hand side denotes: a bare name is the string of
 * itself and is not evaluated; anything else is a computed key, evaluated like
 * any expression and turned into an identifier, so `[:foo: 1]` keys by the
 * interned symbol, `[(k): 1]` by whatever `k` holds, and `[6: 1]` by the string
 * `"6"`.
 */
function* collectionKey(
    ctx: Context,
    keyNode: CSTNode<any>,
): TaskGen<Identifier> {
    const name = bareNameOf(keyNode);
    return name !== undefined
        ? name
        : yield* identifierKey(ctx, yield* ctx.task.eval(keyNode, ctx, []));
}

/**
 * The key a collection shorthand item stands for: the last member name of its
 * target, so `` [`foo.bar:] `` keys by `bar` and `` [`@x:] `` by `x`, exactly
 * as `` [`name:] `` keys by `name`. A computed member keys by its value (``
 * [`foo.(k):] ``), and a parenthesized target by its own value (`` [`(:foo):]
 * `` keys by the symbol).
 */
function* shorthandKey(ctx: Context, node: CSTNode<any>): TaskGen<Identifier> {
    if (node.type === "this" || node.type === "super_or_block")
        return memberNameOf(node) ?? leafText(node);
    if (node.type === "indexing") {
        const member = last(node.children!);
        return member.type === "name" || member.type === "int"
            ? leafText(member)
            : yield* identifierKey(ctx, yield* ctx.task.eval(member, ctx, []));
    }
    if (node.type === "par_exp")
        return yield* identifierKey(ctx, yield* ctx.task.eval(node, ctx, []));
    return leafText(node);
}

const pureValueCache = new WeakMap<CSTNode<any>, any>();

/** Whether every part (recursively) of `node` is marked pure in the grammar. */
export const allPartsPure = (ctx: Context, node: CSTNode<any>): boolean =>
    node.children!.every(
        (part) =>
            (part.type === null ||
                currentModule(ctx)!.grammar[part.type]?.pure) &&
            allPartsPure(ctx, part),
    );

/** Demote a BigInt to a Number when it would be safe to do so. */
const collapseBigInt = (n: bigint): bigint | number => {
    const n2 = Number(n);
    return Number.isFinite(n2) && BigInt(n2) === n ? n2 : n;
};

/**
 * Run implementation for hex/bin literals. The cut after 0x/0b means a missing
 * digit run error-recovers, so if such a child exist then just run it like
 * usual (which throws the error).
 */
export const integerLiteral = (base: number) =>
    makeFormFunc(function* (ctx, node) {
        const findBad = (n: CSTNode<any>): CSTNode<any> | undefined =>
            n.type === "BAD"
                ? n
                : n.children?.map(findBad).find((child) => child !== undefined);
        const bad = findBad(node);
        if (bad) return yield* ctx.task.eval(bad, ctx, []);
        return integerValue(leafText(node), base);
    });

/** The exact value of an integer literal's digits in the given base. */
export const integerValue = (digits: string, base: number): bigint | number =>
    collapseBigInt(
        [...digits].reduce(
            (acc, ch) => acc * BigInt(base) + BigInt(parseInt(ch, base)),
            0n,
        ),
    );

/**
 * The value of a decimal literal: computed exactly, like an integer, when the
 * literal's exact value is an integer in range; the nearest double otherwise.
 */
export const decimalValue = (text: string): bigint | number => {
    if (!/[.e]/i.test(text)) return integerValue(text, 10);
    const [mantissa, exp] = text.split(/e/i);
    const [int, frac = ""] = mantissa!.split(".");
    const decimalPoint = Number(exp ?? 0) - frac.length;
    const sigFigs = BigInt(int + frac);
    if (abs(decimalPoint) <= 10000) {
        if (decimalPoint >= 0)
            return collapseBigInt(sigFigs * 10n ** BigInt(decimalPoint));
        if (sigFigs % 10n ** BigInt(-decimalPoint) === 0n)
            return collapseBigInt(sigFigs / 10n ** BigInt(-decimalPoint));
    }
    return parseFloat(text);
};

/** The one-character escapes an interpolated string recognizes. */
const KNOWN_ESCAPES: Record<string, string> = {
    a: "\x07",
    b: "\b",
    e: "\x1b",
    f: "\f",
    n: "\n",
    r: "\r",
    t: "\t",
    v: "\v",
    z: "\0",
    '"': '"',
    "'": "'",
    "\\": "\\",
};

/**
 * The run implementation shared by both string forms: the parts, each evaluated
 * to the string it stands for, concatenated. The result is cached when every
 * part is pure -- a string with an interpolation in it is not, so it is
 * recomputed, and its interpolations re-evaluated, every time it is evaluated.
 */
export function* stringValue(
    ctx: Context,
    node: CSTNode<any>,
): TaskGen<string> {
    if (pureValueCache.has(node)) return pureValueCache.get(node);
    let out = "";
    for (const part of node.children!)
        out += yield* ctx.task.eval(part, ctx, []);
    if (allPartsPure(ctx, node)) pureValueCache.set(node, out);
    return out;
}

/**
 * The run implementation for `number`: the value of its one part, cached the
 * same way as a string's -- every number part is pure, so a number literal is a
 * constant.
 */
export function* numberValue(
    ctx: Context,
    node: CSTNode<any>,
): TaskGen<bigint | number> {
    if (pureValueCache.has(node)) return pureValueCache.get(node);
    const value = yield* ctx.task.eval(node.children![0]!, ctx, []);
    if (allPartsPure(ctx, node)) pureValueCache.set(node, value);
    return value;
}

export const hexEscape = makeFormFunc(function* (ctx, node) {
    return String.fromCodePoint(parseInt(leafText(node), 16));
});

export const knownEscape = makeFormFunc(function* (ctx, node) {
    const ch = leafText(node);
    const decoded = KNOWN_ESCAPES[ch];
    if (decoded === undefined) {
        return yield* handleError(
            ctx,
            new BSyntaxError("backolon.string.unknown_escape", [ch]),
        );
    }
    return decoded;
});

/**
 * Run a sequence of statement forms: all but the last are evaluated for effect,
 * and the last is forwarded, so the sequence's value is its last statement's.
 * Shared by `exprs` (a whole sequence) and `next_expr` (zero or one
 * statements), which differ only in how much they parse.
 */
export const exprsImpl = makeFormFunc(function* (ctx, node) {
    const children = node.children!;
    for (let i = 0; i + 1 < children.length; i++)
        yield* ctx.task.eval(children[i]!, ctx, []);
    return children.length > 0
        ? new TailCall(last(children), ctx.scope, ctx)
        : null;
});

/** One loader round: an empty statement is Ellipsis, which the loader ignores. */
export const nextExprImpl = makeFormFunc(function* (ctx, node) {
    const children = node.children!;
    return children.length > 0
        ? new TailCall(last(children), ctx.scope, ctx)
        : Ellipsis;
});

type FormImpl = Parameters<typeof makeFormFunc>[0];
type DestructureImpl = (
    ctx: Context,
    node: CSTNode<any>,
    value: any,
    create: boolean,
) => TaskGen<any>;

/**
 * The signature every destructure handler is called with: the target form, the
 * value being distributed into it, and whether name leaves declare (a
 * declaration) or are written through (an assignment).
 */
const DESTRUCTURE_SIG: Signature<
    ["node", "value", "create"],
    never,
    [],
    never
> = {
    byName: {
        node: { kind: "normal" },
        value: { kind: "normal" },
        create: { kind: "normal" },
    },
    head: ["node", "value", "create"],
    tail: [],
};

/**
 * Build a destructure handler from its implementation, the way
 * {@link makeFormFunc} builds a run handler.
 */
export const makeDestructureFunc = (
    impl: DestructureImpl,
): BackolonGrammarHooks["destructure"] =>
    new Builtin<Signature<["node", "value", "create"], never, [], never>, any>(
        function* (ctx, node, value, create) {
            return yield* impl(
                ctx,
                yield* forceToCSTNode(ctx, node),
                value,
                create as boolean,
            );
        },
        DESTRUCTURE_SIG,
    );

/**
 * A name evaluates to a wrapper around a reference to the variable. Evaluation
 * reads the wrapper for any caller that did not whitelist wrappers, so the read
 * -- including the error for a name that does not exist -- happens in the
 * reference's `__get__`, not here.
 */
/** A regex literal: an invalid pattern is a syntax error, not a panic. */
export const regexValue: FormImpl = function* (ctx, node) {
    const pattern = node.children![0]!.text!;
    const flags = node.children![1]!.text!;
    try {
        return new RegExp(pattern, flags);
    } catch (e) {
        return yield* handleError(
            ctx,
            new BSyntaxError(
                "backolon.regex.invalid",
                [pattern, flags, (e as Error).message],
                undefined,
                [],
                { cause: e },
            ),
        );
    }
};

export const nameValue: FormImpl = function* (ctx, node) {
    return new RefWrapper(new NameRef(ctx.scope, leafText(node)), ctx);
};

type CaptureImpl = (ctx: Context, node: CSTNode<any>) => TaskGen<any>;

/**
 * Build a capture handler from its implementation, the way
 * {@link makeDestructureFunc} builds a destructure handler.
 */
export const makeCaptureFunc = (
    impl: CaptureImpl,
): BackolonGrammarHooks["capture"] =>
    new Builtin<Signature<["node"], never, [], never>, any>(function* (
        ctx,
        node,
    ) {
        return yield* impl(ctx, yield* forceToCSTNode(ctx, node));
    }, FORM_SIG);

/** Destructuring into a name: declare it, or write through its reference. */
export const nameDestructure: DestructureImpl = function* (
    ctx,
    node,
    value,
    create,
) {
    const name = leafText(node);
    if (create) {
        // declare as null, then assign normally through a Ref, so a
        // declaration gets everything an assignment gets (__set_name__,
        // callable naming, watchers)
        yield* ctx.scope.addG(name, null, ctx);
    }
    yield* new NameRef(ctx.scope, name).set(ctx, value);
};

/**
 * An indexing evaluates to a reference to the member: the base is evaluated,
 * then each (operator, member) link builds a member reference over the previous
 * link's value -- an {@link AttrRef} for a written name, an {@link ItemRef} for a
 * computed or numeric key. Only the last link stays a reference; the evaluation
 * of the whole form reads it, as with a name.
 */
export const indexingValue: FormImpl = function* (ctx, node) {
    const children = node.children!;
    // If the head is a chain that already went dead (a call on a `?.` link, say),
    // the wrapper reaches this handler, which keeps the next chain (here) from exploding.
    let current = yield* ctx.task.eval(children[0]!, ctx, [NoneWrapper]);
    for (let i = 1; i + 1 < children.length; i += 2) {
        if (current instanceof NoneWrapper) return current;
        if (current instanceof None) return new NoneWrapper(current, ctx);
        const op = children[i]!;
        const member = children[i + 1]!;
        if (
            op.type === "null_dot" &&
            (current === null || current === undefined)
        )
            return new NoneWrapper(new None(current), ctx);
        const key =
            member.type === "name"
                ? leafText(member)
                : yield* ctx.task.eval(member, ctx, []);
        const ref =
            member.type === "name"
                ? new AttrRef(current, key)
                : new ItemRef(current, key);
        current =
            i + 2 < children.length
                ? yield* callValue(ctx, ref.__get__, ref, [])
                : new RefWrapper(ref, ctx);
    }
    return current;
};

/**
 * Root a cascade section at the receiver: the section is an ordinary form whose
 * head fragment -- the leftmost operand, reached by descending first children
 * -- is a member with no base of its own. Rebuild the form along that spine
 * with the fragment replaced by a synthetic form standing for a reference to
 * the receiver's member, so every position the fragment can occupy (call
 * callee, assignment target, indexing base, plain value) sees the reference
 * exactly as if the member had been written out in full. A parenthesized
 * fragment is a computed key, evaluated here and used as the reference's key.
 */
function* rootSection(
    ctx: Context,
    receiver: any,
    form: CSTNode<any>,
): TaskGen<CSTNode<any>> {
    if (form.type === "name")
        return makeValueForm(
            form.span,
            new RefWrapper(new AttrRef(receiver, leafText(form)), ctx),
        );
    if (form.type === "par_exp") {
        const key = yield* ctx.task.eval(form.children![0]!, ctx, []);
        return makeValueForm(
            form.span,
            new RefWrapper(new ItemRef(receiver, key), ctx),
        );
    }
    const children = form.children!;
    if (!children.length) return form;
    return new CSTNode(
        form.span,
        form.type,
        [yield* rootSection(ctx, receiver, children[0]!), ...children.slice(1)],
        form.ignored,
        form.tag,
        form.text,
        form.errorExpected,
    );
}

/**
 * A cascade (`recv..section..section`): the receiver is evaluated once, each
 * section is evaluated against it for its effects, and the cascade's value is
 * the receiver itself. A `?..` link whose receiver is None skips its section
 * and every later one -- the receiver never changes, so the cascade is done.
 */
export const cascadeImpl: FormImpl = function* (ctx, node) {
    const children = node.children!;
    const receiver = yield* ctx.task.eval(children[0]!, ctx, []);
    for (let i = 1; i + 1 < children.length; i += 2) {
        if (
            children[i]!.type === "up_dot_null" &&
            (receiver === null ||
                receiver === undefined ||
                receiver instanceof None)
        )
            return receiver;
        yield* ctx.task.eval(
            yield* rootSection(ctx, receiver, children[i + 1]!),
            ctx,
            [],
        );
    }
    return receiver;
};

/**
 * A call: evaluate the callee, then call it with the argument forms, which the
 * call machinery binds against its signature.
 */
export const callImpl: FormImpl = function* (ctx, node) {
    // A maybe-call node carries its null dot between the callee and the
    // args; a plain call node is just the two of them.
    const calleeNode = node.children[0]!;
    const argsNode = last(node.children);
    // Whitelist NoneWrapper so we can chain its value calls, and RefWrapper
    // so a method call can see its receiver before the reference is read.
    const callee = yield* ctx.task.eval(calleeNode, ctx, [
        NoneWrapper,
        RefWrapper,
    ]);
    let callable: any = callee;
    let thisArg: any;
    if (callee instanceof NoneWrapper) callable = callee.ref;
    else if (callee instanceof RefWrapper) {
        const ref = callee.ref;
        thisArg = ref.hasThis ? ref.this_ : undefined;
        callable = yield* callValue(ctx, callee.__unwrap__, callee, []);
    }
    // A maybe-call (`callee?.(args)`) whose callee came out null or
    // undefined does not happen at all: no argument is evaluated, and the
    // null is the call's value. (A callee on a dead `?.` chain is a None, whose own lazy `__call__` above handles it.)
    if (
        node.type === "maybe_call" &&
        (callable === null || callable === undefined)
    )
        return callable;
    // Tail call!
    return yield* callValue(
        ctx.withCallSite(node.span),
        callable,
        thisArg,
        argsNode!.children!,
        false,
        true,
    );
};

/** `callee::(args)`: construct an instance of the callee. */
export const constructImpl: FormImpl = function* (ctx, node) {
    const { 0: calleeNode, 1: argsNode } = node.children!;
    const callable = yield* ctx.task.eval(calleeNode!, ctx, []);
    return yield* constructValue(
        ctx.withCallSite(node.span),
        callable,
        argsNode!.children!,
        false,
        true,
    );
};

/**
 * A collection literal: an object if it has keyword items, an array otherwise.
 * The keyword items are `kw` pairs, `` `name: `` shorthands (the key is the
 * name as written, the value is what it evaluates to) and `...:` splats (the
 * value must be a mapping, whose entries are merged in). The positional items
 * are plain expressions and `...` splats (the value must be iterable -- the
 * same rule as a call's splat -- and its items are spread in place). Mixing the
 * two kinds is an error.
 */
export const collectionValue: FormImpl = function* (ctx, node) {
    const children = node.children!;
    if (children.length === 1) {
        if (children[0]!.type === "empty_list") return [];
        if (children[0]!.type === "empty_map") return {};
    }
    const isMapItem = (item: CSTNode<any>) =>
        item.type === "kw" ||
        item.type === "collection_shorthand" ||
        item.type === "splat_kw";
    const mapItem = children.findIndex(isMapItem);
    const listItem = children.findIndex((item) => !isMapItem(item));
    if (mapItem >= 0 && listItem >= 0)
        return yield* handleError(
            ctx.addTraceback(
                undefined,
                (mapItem > listItem ? children[mapItem] : children[listItem])!
                    .span,
                StackEntryKind.CONTROL_FLOW,
            ),
            new BSyntaxError("backolon.eval.mixed_list_and_map"),
        );
    if (mapItem >= 0) {
        const obj: Record<Identifier, any> = {};
        for (let i = 0; i < children.length; i++) {
            const item = children[i]!;
            if (item.type === "kw") {
                const { 0: keyNode, 1: valueNode } = item.children!;
                const key = yield* collectionKey(ctx, keyNode!);
                obj[key] = yield* ctx.task.eval(valueNode!, ctx, []);
            } else if (item.type === "collection_shorthand") {
                const keyNode = item.children![0]!;
                if (keyNode.type === "par_exp") {
                    // The target's value is both key and value; evaluate
                    // it once.
                    const value = yield* ctx.task.eval(keyNode, ctx, []);
                    obj[yield* identifierKey(ctx, value)] = value;
                } else {
                    const key = yield* shorthandKey(ctx, keyNode);
                    obj[key] = yield* ctx.task.eval(keyNode, ctx, []);
                }
            } else {
                const value = yield* ctx.task.eval(item.children![0]!, ctx, []);
                if (value instanceof Map)
                    for (const { 0: k, 1: v } of value)
                        obj[yield* identifierKey(ctx, k)] = v;
                else if (
                    value !== null &&
                    typeof value === "object" &&
                    !isArray(value)
                ) {
                    const pairs = objectEntries(value);
                    for (let i = 0; i < pairs.length; i++) {
                        const { 0: k, 1: v } = pairs[i]!;
                        obj[k] = v;
                    }
                } else {
                    return yield* handleError(
                        ctx.addTraceback(
                            undefined,
                            item.span,
                            StackEntryKind.CONTROL_FLOW,
                        ),
                        new BTypeError(
                            "backolon.call.kw_splat.not_a_mapping",
                            value,
                        ),
                    );
                }
            }
        }
        return obj;
    }
    const arr: any[] = [];
    for (let i = 0; i < children.length; i++) {
        const item = children[i]!;
        if (item.type === "splat") {
            const value = yield* ctx.task.eval(item.children![0]!, ctx, []);
            arr.push(...(yield* iterateAll(ctx, value, false)));
        } else arr.push(yield* ctx.task.eval(item, ctx, []));
    }
    return arr;
};

/**
 * Destructuring into a collection pattern: the value's parts go to the
 * corresponding subpatterns -- by position for a list pattern, by key for a map
 * pattern.
 */
export const collectionDestructure: DestructureImpl = function* (
    ctx,
    node,
    value,
    create,
) {
    const children = node.children!;
    const mismatch = () =>
        handleError(
            ctx,
            new BTypeError("backolon.variable.destructure_mismatch", [value]),
        );
    if (
        children.some(
            (item) =>
                item.type === "kw" || item.type === "collection_shorthand",
        )
    ) {
        if (value === null || typeof value !== "object")
            return yield* mismatch();
        // Destructuring a module is the import-from idiom
        // (let [`name:] = import "..."): a lazy builtin module's body must
        // have run before its members can be read.
        if (value instanceof LazyBuiltinModule) yield* value.ensureLoaded(ctx);
        for (const item of children) {
            if (item.type !== "kw" && item.type !== "collection_shorthand")
                return yield* mismatch();
            // A shorthand item [`target:] binds the member named by the
            // target's last member to the target itself ([`@x:] assigns
            // @x); a kw item [key: pattern] binds by key.
            const { 0: keyNode, 1: subpattern } =
                item.type === "kw"
                    ? item.children!
                    : [item.children![0]!, item.children![0]!];
            const ref = new AttrRef(
                value,
                item.type === "kw"
                    ? yield* collectionKey(ctx, keyNode!)
                    : yield* shorthandKey(ctx, keyNode!),
            );
            yield* destructure(
                ctx,
                subpattern!,
                yield* callValue(ctx, ref.__get__, ref, []),
                create,
            );
        }
        return;
    }
    if (!isArray(value)) return yield* mismatch();
    for (let i = 0; i < children.length; i++) {
        yield* destructure(ctx, children[i]!, value[i], create);
    }
};

/**
 * Capturing a collection pattern as a tree of references shaped like the
 * pattern: a list of the subpatterns' captures, or an object of them by key for
 * a map pattern. The mirror image of {@link collectionDestructure}.
 */
export const collectionCapture: CaptureImpl = function* (ctx, node) {
    const children = node.children!;
    if (
        children.some(
            (item) =>
                item.type === "kw" || item.type === "collection_shorthand",
        )
    ) {
        const obj: Record<Identifier, CapturedTarget> = {};
        for (let i = 0; i < children.length; i++) {
            const item = children[i]!;
            if (item.type !== "kw" && item.type !== "collection_shorthand")
                continue;
            const { 0: keyNode, 1: subpattern } =
                item.type === "kw"
                    ? item.children!
                    : [item.children![0]!, item.children![0]!];
            const key =
                item.type === "kw"
                    ? yield* collectionKey(ctx, keyNode!)
                    : yield* shorthandKey(ctx, keyNode!);
            obj[key] = yield* captureTarget(ctx, subpattern!);
        }
        return obj;
    }
    const arr: CapturedTarget[] = [];
    for (let i = 0; i < children.length; i++) {
        arr.push(yield* captureTarget(ctx, children[i]!));
    }
    return arr;
};

/**
 * An assignment operator's implementation. `op` is "=" for a plain assignment,
 * "&&" or "||" for a short-circuiting one, or a binary operator's name ("add",
 * "mul", ...) for a compound one.
 */
const assignmentFactory = (op: string): FormImpl =>
    function* (ctx, node) {
        const { 0: targetNode, 1: valueNode } = node.children!;
        if (op === "=")
            return yield* assignOrDestructure(ctx, targetNode!, valueNode!);
        // Every other assignment resolves the target once, reads it,
        // combines, and writes the result back through the same reference:
        // the target's parts are evaluated exactly once.
        const target = yield* nodeToRef(ctx, targetNode!);
        const current = yield* callValue(ctx, target.__get__, target, []);
        if (op === "&&" || op === "||") {
            const truthy = yield* bool(ctx, current);
            if ((op === "&&") !== truthy) return current;
            const value = yield* ctx.task.eval(valueNode!, ctx, []);
            yield* target.set(ctx, value);
            return value;
        }
        // An in-place method, when one exists, is expected to implement the whole thing.
        // We actually ignore a NotImplemented result if so!
        const inPlaceMethod = current?.[`__i${op}__`];
        if (inPlaceMethod !== undefined) {
            const result = yield* callValue(ctx, inPlaceMethod, current, [
                valueNode!,
            ]);
            yield* target.set(ctx, result);
            return result;
        }
        const rhs = yield* ctx.task.eval(valueNode!, ctx, []);
        const result = yield* runBinaryMethod(ctx, op, current, rhs);
        yield* target.set(ctx, result);
        return result;
    };

/** A ready run handler for an assignment operator node. */
export const makeAugmentedAssignment = (
    op: string,
): BackolonGrammarHooks["run"] => makeFormFunc(assignmentFactory(op));

/**
 * Old-assignment (`target <- value`): assign like `=`, but evaluate to what the
 * target held before -- for a destructuring pattern, a value shaped like the
 * pattern with the old values substituted in. The target is resolved once into
 * a tree of references, read, and then written through the same references, so
 * nothing written once is evaluated twice. The old value is read before the
 * right side is evaluated, so a right side that assigns the target itself does
 * not disturb it.
 */
export const oldAssignmentImpl: FormImpl = function* (ctx, node) {
    const { 0: targetNode, 1: valueNode } = node.children!;
    const captured = yield* captureTarget(ctx, targetNode!);
    const old = yield* readCaptured(ctx, captured);
    if (captured instanceof Ref) {
        // a single location: write through __set__ with the form, exactly
        // like a plain assignment, so a lazy assign override still applies
        const ref = captured as Ref;
        yield* callValue(ctx, ref.__set__, ref, [valueNode!], false);
    } else {
        const value = yield* ctx.task.eval(valueNode!, ctx, []);
        yield* writeCaptured(ctx, captured, value);
    }
    return old;
};

/**
 * A binary operator node's implementation: both operands are evaluated, then
 * the operator dispatches to the operands' dunders.
 */
const binaryMethodFactory = (op: string): FormImpl =>
    function* (ctx, node) {
        const { 0: leftNode, 1: rightNode } = node.children!;
        const left = yield* ctx.task.eval(leftNode!, ctx, []);
        const right = yield* ctx.task.eval(rightNode!, ctx, []);
        return yield* runBinaryMethod(ctx, op, left, right);
    };

/** A ready run handler for a binary operator node. */
export const makeBinaryMethod = (op: string): BackolonGrammarHooks["run"] =>
    makeFormFunc(binaryMethodFactory(op));

const comparisonOps: Record<string, ComparisonOp> = {
    less: "lt",
    greater: "gt",
    lte: "le",
    gte: "ge",
    equal: "eq",
    not_equal: "ne",
};

/**
 * A comparison chain: each adjacent pair is compared in turn, with each operand
 * evaluated exactly once; the chain is the Boolean conjunction of its links.
 */
export const comparisonImpl: FormImpl = function* (ctx, node) {
    const children = node.children!;
    let left = yield* ctx.task.eval(children[0]!, ctx, []);
    for (let i = 1; i < children.length; i += 2) {
        const right = yield* ctx.task.eval(children[i + 1]!, ctx, []);
        const ok = yield* compare(
            ctx,
            left,
            right,
            comparisonOps[children[i]!.type]!,
        );
        if (!ok) return false;
        left = right;
    }
    return true;
};

/**
 * `&&` / `and` and `||` / `or`: short-circuiting, and like their compound
 * assignment counterparts they yield the deciding operand, not a boolean.
 */
const logicalFactory = (isAnd: boolean): FormImpl =>
    function* (ctx, node) {
        const { 0: leftNode, 1: rightNode } = node.children!;
        const left = yield* ctx.task.eval(leftNode!, ctx, []);
        if ((yield* bool(ctx, left)) === isAnd)
            return new TailCall(rightNode!, ctx.scope, ctx);
        return left;
    };

/** A ready run handler for a logical operator node. */
export const makeLogicalMethod = (
    isAnd: boolean,
): BackolonGrammarHooks["run"] => makeFormFunc(logicalFactory(isAnd));

/** `cond ? then : else`: only the taken branch is evaluated. */
export const ternaryImpl: FormImpl = function* (ctx, node) {
    const { 0: condNode, 1: thenNode, 2: elseNode } = node.children!;
    const cond = yield* ctx.task.eval(condNode!, ctx, []);
    return new TailCall(
        (yield* bool(ctx, cond)) ? thenNode! : elseNode!,
        ctx.scope,
        ctx,
    );
};

const simpleUnaryHelper = (dunder: string): FormImpl =>
    function* (ctx, node) {
        const value = yield* ctx.task.eval(node.children![0]!, ctx, []);
        const method = value?.[`__${dunder}__`];
        if (method !== undefined) {
            const result = yield* callValue(ctx, method, value, [], true);
            if (result !== NotImplemented) return result;
        }
        return yield* handleError(
            ctx,
            new BTypeError("backolon.operator.unary.wrong_type", [
                dunder,
                value,
            ]),
        );
    };

/** `-x`: the operand's `__neg__`. */
export const negateImpl = simpleUnaryHelper("neg");

/** `~x`: the operand's `__invert__`. */
export const bitNotImpl = simpleUnaryHelper("invert");

/** `+x`: the operand's `__abs__`. */
export const posImpl = simpleUnaryHelper("abs");

/**
 * `` `form ``: quote. A name quotes to its own text; anything else quotes to a
 * block holding the form, which evaluates it in the environment the quote was
 * written in when called.
 */
export const quoteImpl: FormImpl = function* (ctx, node) {
    const form = node.children![0]!;
    if (form.type === "name") return leafText(form);
    if (isLiteralForm(ctx, form)) return yield* ctx.task.eval(form, ctx, []);
    return new Block([form], ctx.scope);
};

/**
 * A form is a literal if every named node in it is one: the grammar flags each
 * entry that only ever stands for its own value `literal: true`, so a form
 * built entirely from those (a number, a plain string) evaluates to itself,
 * while anything with an unflagged node in it -- an interpolation in a string,
 * say -- is a computation and quotes to a block instead.
 */
const isLiteralForm = (ctx: Context, form: CSTNode<any>): boolean =>
    form.children!.every(
        (part) =>
            (part.type === null ||
                currentModule(ctx)!.grammar[part.type]?.literal) &&
            isLiteralForm(ctx, part),
    );

/** A synthetic `value` form: evaluates to the value an unquote embedded. */
export const valueImpl: FormImpl = function* (ctx, node) {
    return formValue(node);
};

/**
 * A symbol (`:name` interned, `::name` unique): the member is taken literally
 * -- a name or integer member is its text, a parenthesized member is evaluated
 * and stringified -- and turned into a Javascript symbol of that description.
 */
const symbolImpl = (maker: (description: string) => symbol): FormImpl =>
    function* (ctx, node) {
        const member = node.children?.[0];
        // Error recovery / a synthetic form can leave no usable member:
        // that is a syntax error, not a Javascript throw from the maker.
        if (member === undefined || member.type === "BAD")
            return yield* handleError(
                ctx,
                new BSyntaxError("backolon.syntax.unparsed", [node]),
            );
        const description =
            member.type === "name" || member.type === "int"
                ? leafText(member)
                : String(yield* ctx.task.eval(member, ctx, []));
        if (description === null || description === undefined)
            return yield* handleError(
                ctx,
                new BSyntaxError("backolon.syntax.unparsed", [node]),
            );
        return maker(description);
    };
export const symImpl: FormImpl = symbolImpl(Symbol.for);
export const uniqueSymImpl: FormImpl = symbolImpl(Symbol);

/**
 * An option (`.name`): selects one of the enum options of the parameter whose
 * argument is being processed -- doargs exposes the parameter's options mapping
 * under {@link OPTIONS_KEY} while it processes the argument -- and evaluates
 * the expression mapped to the name.
 */
export const optionImpl: FormImpl = function* (ctx, node) {
    const member = node.children![0]!;
    const name =
        member.type === "name"
            ? leafText(member)
            : yield* ctx.task.eval(member, ctx, []);
    const { 0: options } = ctx.scope.getC(OPTIONS_KEY);
    if (options === undefined || !Reflect.has(options, name))
        return yield* handleError(
            ctx,
            new BTypeError("backolon.call.no_such_option", [
                name,
                options ? Reflect.ownKeys(options) : [],
            ]),
        );
    return yield* ctx.task.eval(options[name], ctx, []);
};

/**
 * The member reference a "this" or "super_or_block" form denotes, given the
 * container value (`@` itself, or the `super()` proxy): no children is the
 * container itself; a name child is an attribute of it; an option node plus
 * member is the `@.member` / `^.member` form; anything else is a parenthesized
 * computed key. The reference is wrapped like an indexing's, so it can be read,
 * assigned, called through, or deleted.
 */
function* memberRefOf(
    ctx: Context,
    node: CSTNode<any>,
    container: any,
): TaskGen<any> {
    const children = node.children!;
    if (children.length === 0) return container;
    let key: any;
    let isAttr = false;
    const memberKey = function* (member: CSTNode<any>) {
        if (member.type === "name") {
            isAttr = true;
            return leafText(member);
        }
        return yield* ctx.task.eval(member, ctx, []);
    };
    if (children[0]!.type === "option") {
        // `@.member`: the option node, then the member. (Older
        // templates may carry the member inside the option node.)
        const member = children[1] ?? children[0]!.children![0]!;
        key = yield* memberKey(member);
    } else if (children[0]!.type === "name") {
        key = leafText(children[0]!);
        isAttr = true;
    } else {
        // `@(key)`: a parenthesized computed key.
        key = yield* ctx.task.eval(children[0]!, ctx, []);
    }
    return new RefWrapper(
        isAttr ? new AttrRef(container, key) : new ItemRef(container, key),
        ctx,
    );
}

/**
 * A this form: bare `@` is the current `this` itself, which the enclosing
 * lambda's invocation binds under {@link THIS_KEY}; `@name` and `@.(key)` are
 * references to a member of it, like an indexing, so they can be read or
 * assigned through. `@(key)` is the computed-key form. With no `this` in scope,
 * all of them are the no_this error.
 */
export const thisImpl: FormImpl = function* (ctx, node) {
    const { 0: thisValue, 1: found } = ctx.scope.getC(THIS_KEY);
    if (!found || thisValue === undefined || thisValue === null)
        return yield* handleError(
            ctx,
            new BTypeError("backolon.eval.no_this", []),
        );
    return yield* memberRefOf(ctx, node, thisValue);
};

/**
 * A super form: `^name` is `super().name`, bare `^` the `super()` proxy itself,
 * and `^.name` / `^(key)` the other member forms -- the exact analogue of
 * {@link thisImpl} with the container taken from calling whatever `super` is in
 * scope with no arguments. The grammar is builtin but `super` is not:
 * `core:oop` injects the zero-argument `super()` into class bodies, so methods
 * close over it and the search continues after the defining class, exactly as
 * an explicit `super()` call would. With no `super` in scope it is the no_super
 * error; a `super` that needs arguments (the explicit `core:oop` export,
 * outside a method) errors from its own call. (In a parameter list `^name`
 * never reaches here: signature parsing claims it as a block parameter
 * marker.)
 */
export const superOrBlockImpl: FormImpl = function* (ctx, node) {
    const { 0: superFn, 1: found } = ctx.scope.getC("super");
    if (!found)
        return yield* handleError(
            ctx,
            new BTypeError("backolon.eval.no_super", []),
        );
    const proxy = yield* callValue(ctx, superFn, undefined, [], true);
    return yield* memberRefOf(ctx, node, proxy);
};

/** An unquote that reaches evaluation was never inside a template. */
export const unquoteImpl: FormImpl = function* (ctx, node) {
    return yield* handleError(
        ctx,
        new BTypeError("backolon.eval.quasiquote.too_many_unquotes", [node]),
    );
};

/** An unquote-splicing that reaches evaluation has nothing to splice into. */
export const unquoteSplicingImpl: FormImpl = function* (ctx, node) {
    return yield* handleError(
        ctx,
        new BTypeError("backolon.eval.quasiquote.bad_splice", [node]),
    );
};

/** Node types whose children are a sequence of forms a `$.` can splice into. */
const SPLICEABLE_PARENTS: ReadonlySet<string> = new Set(["exprs", "args"]);

/**
 * `{...}`: a template. The unquotes that belong to this template (depth 1) are
 * evaluated and embedded in the form; the result is a block holding the
 * rewritten forms, in the environment the template was written in. Deeper
 * unquotes belong to nested templates and are left for them.
 *
 * The rewrite goes through the CST rewriter in three passes: gather the depth-1
 * unquotes and unquote-splicing, compute what each one is replaced with
 * (evaluating it -- the rewriter itself is synchronous, so this cannot happen
 * inside a visitor), then walk again to apply the replacements.
 */
export const quasiquoteImpl: FormImpl = function* (ctx, node) {
    const exprs = node.children![0]!;
    // Pass 1: gather. Visits are pre-order, so a node's depth -- the
    // quasiquote depth of the region it sits in -- is computed from its
    // parent's: entering a template deepens it, entering an unquote's
    // operand shallows it.
    const depths = new WeakMap<CSTNode<any>, number>();
    const gathered: [node: CSTNode<any>, parent: CSTNode<any> | null][] = [];
    traverseCST(exprs, (path) => {
        const { node: current, parent } = path;
        const depth =
            parent === null
                ? 1
                : (depths.get(parent) ?? 1) +
                  (parent.type === "quasiquote"
                      ? 1
                      : parent.type === "unquote" ||
                          parent.type === "unquote_splicing"
                        ? -1
                        : 0);
        depths.set(current, depth);
        if (
            depth === 1 &&
            (current.type === "unquote" || current.type === "unquote_splicing")
        ) {
            gathered.push([current, parent] as const);
            path.skip();
        }
    });
    // Pass 2: compute the replacements.
    const replacements = new Map<CSTNode<any>, CSTNode<any>[]>();
    for (let i = 0; i < gathered.length; i++) {
        const { 0: unquote, 1: parent } = gathered[i]!;
        if (
            unquote.type === "unquote_splicing" &&
            (parent === null || !SPLICEABLE_PARENTS.has(parent.type ?? ""))
        )
            return yield* handleError(
                ctx.addTraceback(
                    undefined,
                    unquote.span,
                    StackEntryKind.CONTROL_FLOW,
                ),
                new BTypeError("backolon.eval.quasiquote.bad_splice", [
                    unquote,
                ]),
            );
        const value = yield* ctx.task.eval(unquote.children![0]!, ctx, []);
        if (unquote.type === "unquote") {
            replacements.set(unquote, [makeValueForm(unquote.span, value)]);
        } else if (
            parent !== null &&
            SPLICEABLE_PARENTS.has(parent.type ?? "")
        ) {
            if (value instanceof Block) replacements.set(unquote, value.forms);
            else if (isArray(value))
                replacements.set(
                    unquote,
                    value.map((element) =>
                        makeValueForm(unquote.span, element),
                    ),
                );
            else
                return yield* handleError(
                    ctx.addTraceback(
                        undefined,
                        unquote.span,
                        StackEntryKind.CONTROL_FLOW,
                    ),
                    new BTypeError("backolon.eval.quasiquote.bad_splice", [
                        value,
                    ]),
                );
        }
    }
    // Pass 3: apply them.
    const processed = traverseCST(exprs, (path) => {
        const replacement = replacements.get(path.node);
        if (replacement !== undefined) {
            path.replaceWith(...replacement);
            path.skip();
        }
    });
    return new Block([...processed.children], ctx.scope);
};

/** `!x`: the boolean negation of the operand's truthiness. */
export const notImpl: FormImpl = function* (ctx, node) {
    return !(yield* bool(
        ctx,
        yield* ctx.task.eval(node.children![0]!, ctx, []),
    ));
};

/** `#x`: the operand's `__len__`. */
export const lengthImpl: FormImpl = function* (ctx, node) {
    return yield* length(
        ctx,
        yield* ctx.task.eval(node.children![0]!, ctx, []),
    );
};

/**
 * `%x`: the rich-collection prefix -- a list becomes a Set of its items, a map
 * literal becomes a real Map; Sets and Maps are already rich. Any other value
 * is identity.
 */
export const richCollectionImpl: FormImpl = function* (ctx, node) {
    const value = yield* ctx.task.eval(node.children![0]!, ctx, []);
    if (isArray(value)) return new Set(value);
    if (value instanceof Set || value instanceof Map) return value;
    if (typeof value === "object" && value !== null)
        return new Map(objectEntries(value));
    return value;
};

/** Calls the object's `__contains__` method. */
function* contains(ctx: Context, haystack: any, needle: any): TaskGen<boolean> {
    const method = haystack?.__contains__;
    if (method) {
        const result = yield* callValue(ctx, method, haystack, [needle], true);
        if (result !== NotImplemented) return yield* bool(ctx, result);
    }
    return yield* handleError(
        ctx,
        new BTypeError("backolon.operator.binary.incompatible_types", [
            "contains",
            needle,
            haystack,
        ]),
    );
}

/** `needle in haystack`, or `needle <: haystack`. */
export const needleInHaystackImpl: FormImpl = function* (ctx, node) {
    const { 0: needleNode, 1: haystackNode } = node.children!;
    const needle = yield* ctx.task.eval(needleNode!, ctx, []);
    const haystack = yield* ctx.task.eval(haystackNode!, ctx, []);
    return yield* contains(ctx, haystack, needle);
};

/** `haystack has needle`, or `haystack :> needle`. */
export const haystackHasNeedleImpl: FormImpl = function* (ctx, node) {
    const { 0: haystackNode, 1: needleNode } = node.children!;
    const haystack = yield* ctx.task.eval(haystackNode!, ctx, []);
    const needle = yield* ctx.task.eval(needleNode!, ctx, []);
    return yield* contains(ctx, haystack, needle);
};

/** `a is b`: `b(a)` */
export const normalPredicateImpl: FormImpl = function* (ctx, node) {
    const { 0: leftNode, 1: rightNode } = node.children!;
    return yield* bool(
        ctx,
        yield* callValue(
            ctx,
            yield* ctx.task.eval(rightNode!, ctx, []),
            undefined,
            [leftNode!],
        ),
    );
};

/** `a is not b`: `!b(a)` */
export const invertedPredicateImpl: FormImpl = function* (ctx, node) {
    const { 0: leftNode, 1: rightNode } = node.children!;
    return !(yield* bool(
        ctx,
        yield* callValue(
            ctx,
            yield* ctx.task.eval(rightNode!, ctx, []),
            undefined,
            [leftNode!],
        ),
    ));
};

/**
 * A block body: a single same-line form, or an `exprs` sequence. Either way it
 * is one child, forwarded as-is.
 */
export const bodyExprsImpl: FormImpl = function* (ctx, node) {
    return node.children!.length > 0
        ? new TailCall(node.children![0]!, ctx.scope, ctx)
        : null;
};

/** `do ... end` / `begin ... end`: a block; its body's value is its own. */
export const doImpl: FormImpl = function* (ctx, node) {
    return new TailCall(node.children![0]!, ctx.scope, ctx);
};

/**
 * `if cond then ... else ... end`: the taken branch is the value; an untaken
 * branch without an `else` is `null`.
 */
export const ifImpl: FormImpl = function* (ctx, node) {
    const { 0: condNode, 1: branch } = node.children!;
    const cond = yield* ctx.task.eval(condNode!, ctx, []);
    if (yield* bool(ctx, cond))
        return new TailCall(branch!.children![0]!, ctx.scope, ctx);
    if (branch!.type === "if_else")
        return new TailCall(branch!.children![1]!, ctx.scope, ctx);
    return null;
};

/**
 * The control-flow signals `break` and `continue` throw. They are plain
 * Javascript errors, not Backolon errors, so error handlers never see them; the
 * loop identity tag decides which loop a signal belongs to, so a
 * `break`/`continue` function can be passed into other calls and still affect
 * the loop it was created for -- and only that loop.
 */
class Break extends Signal {
    constructor(
        tag: ControlToken,
        readonly value: any,
    ) {
        super(tag);
    }
}
class Continue extends Signal {}

/**
 * The environment a loop body runs in: the current one, plus the loop's own
 * `break` and `continue` functions. One such environment per loop execution,
 * shared by all its iterations, so names declared in the body persist across
 * iterations but not past the loop.
 */
const loopEnv = (
    ctx: Context,
    breakTag: ControlToken,
    continueTag: ControlToken,
): Env =>
    new Env(
        [ctx.scope],
        new Map<Identifier, any>([
            [
                "break",
                new Builtin(function* (ctx: Context, arg) {
                    return yield* exitControl(
                        ctx,
                        breakTag,
                        () => new Break(breakTag, arg),
                    );
                }, ONE_ARG_OPT_SIG),
            ],
            [
                "continue",
                new Builtin<any, any>(function* (
                    ctx: Context,
                    ..._args: any[]
                ) {
                    return yield* exitControl(
                        ctx,
                        continueTag,
                        () => new Continue(continueTag),
                    );
                }, NO_ARGS_SIG),
            ],
        ]),
    );

/**
 * One loop execution's break/continue tokens, sharing an extent that ends when
 * the loop does: stored handles called afterwards are stale.
 */
const loopTags = () => {
    const extent = new ControlExtent();
    return {
        extent,
        breakTag: new ControlToken("break", "loop", extent),
        continueTag: new ControlToken("continue", "loop", extent),
    };
};

/**
 * `while cond ... end`: re-evaluates the condition before each iteration; the
 * value is the last body value, or `null` if the body never ran. `break(value)`
 * ends the loop early and supplies its value instead.
 */
export const whileImpl: FormImpl = function* (ctx, node) {
    const { 0: condNode, 1: body } = node.children!;
    const { extent, breakTag, continueTag } = loopTags();
    const bodyCtx = ctx.setScope(loopEnv(ctx, breakTag, continueTag));
    let result: any = null;
    let iterations = 0;
    try {
        while (yield* bool(ctx, yield* ctx.task.eval(condNode!, ctx, []))) {
            ctx.task.vm.emit("loop_check", ++iterations);
            try {
                result = yield* ctx.task.eval(body!, bodyCtx, []);
            } catch (e) {
                if (e instanceof Continue && e.tag === continueTag) continue;
                throw e;
            }
        }
    } catch (e) {
        if (e instanceof Break && e.tag === breakTag) return e.value;
        throw e;
    } finally {
        extent.alive = false;
    }
    return result;
};

/**
 * `for pattern = iterable ... end`: the header is an assignment node whose
 * target is the loop pattern and whose value form is the iterable, evaluated
 * once. Each item is destructured into the pattern before the body runs. Lists
 * yield their items, strings their characters, Sets their values, and Maps
 * their `[key, value]` entries; the value is the last body value.
 */
export const forImpl: FormImpl = function* (ctx, node) {
    const { 0: header, 1: body } = node.children!;
    // The grammar actually doesn't require an assignment expression
    // (it only enters at the assignment precedence level), so check if it's
    // a real assignment first
    if (
        header === undefined ||
        typeof header.type !== "string" ||
        !header.type.endsWith("_assign") ||
        (header.children?.length ?? 0) < 2
    )
        return yield* handleError(
            ctx,
            new BSyntaxError("backolon.syntax.unparsed", [node]),
        );
    const { 0: pattern, 1: iterableNode } = header.children!;
    const iterable = yield* ctx.task.eval(iterableNode!, ctx, []);
    const iterator = yield* getIterator(ctx, iterable);
    const { extent, breakTag, continueTag } = loopTags();
    const bodyCtx = ctx.setScope(loopEnv(ctx, breakTag, continueTag));
    let result: any = null;
    let iterations = 0;
    try {
        for (;;) {
            const item = yield* nextItem(ctx, iterator);
            if (item === Ellipsis) break;
            ctx.task.vm.emit("loop_check", ++iterations);
            yield* destructure(bodyCtx, pattern!, item, true);
            try {
                result = yield* ctx.task.eval(body!, bodyCtx, []);
            } catch (e) {
                if (e instanceof Continue && e.tag === continueTag) continue;
                throw e;
            }
        }
    } catch (e) {
        if (e instanceof Break && e.tag === breakTag) return e.value;
        throw e;
    } finally {
        extent.alive = false;
    }
    return result;
};

/** Evaluate a pipe's right-hand form with `it` bound to the piped value. */
const evalWithIt = function* (
    ctx: Context,
    form: CSTNode<any>,
    value: any,
): TaskGen<any> {
    const env = new Env([ctx.scope], new Map<Identifier, any>([["it", value]]));
    return yield* ctx.task.eval(form, ctx.setScope(env), []);
};

/**
 * `value |> form`: evaluate the form with `it` bound to the value. The form is
 * usually an expression that mentions `it`, which is how the value flows into
 * it.
 */
export const normalPipeImpl: FormImpl = function* (ctx, node) {
    const { 0: lhs, 1: form } = node.children!;
    const value = yield* ctx.task.eval(lhs!, ctx, []);
    // A single expression, so it can be tail-call optimized instead of
    // using evalWithIt.
    return new TailCall(
        form!,
        new Env([ctx.scope], new Map<Identifier, any>([["it", value]])),
        ctx,
    );
};

/**
 * `values |?> form`: keep the items the form, evaluated with `it` bound to each
 * item in turn, is truthy for. The result is the same kind of collection as the
 * input.
 */
export const filterPipeImpl: FormImpl = function* (ctx, node) {
    const { 0: lhs, 1: form } = node.children!;
    const iterable = yield* ctx.task.eval(lhs!, ctx, []);
    function* keep(item: any): TaskGen<boolean> {
        return yield* bool(ctx, yield* evalWithIt(ctx, form!, item));
    }
    // Collection in, same collection out; any other iterable (a
    // generator, say) stays lazy and returns an iterable.
    if (iterable instanceof Map) {
        const out = new Map();
        for (const entry of iterable)
            if (yield* keep(entry)) out.set(entry[0], entry[1]);
        return out;
    }
    if (typeof iterable === "string") {
        let out = "";
        for (const ch of iterable) if (yield* keep(ch)) out += ch;
        return out;
    }
    if (iterable instanceof Set) {
        const out = new Set();
        for (const item of iterable) if (yield* keep(item)) out.add(item);
        return out;
    }
    if (isArray(iterable)) {
        const out: any[] = [];
        for (const item of iterable) if (yield* keep(item)) out.push(item);
        return out;
    }
    return yield* lazyIterate(ctx, iterable, function* (item) {
        return (yield* keep(item)) ? item : Ellipsis;
    });
};

/**
 * `values |+>[seed] form`: fold the items into one value. The seed form (an
 * exprs, so an empty bracket starts from null) is the initial accumulator; the
 * step form runs per item with `_` bound to the accumulator so far and `it` to
 * the item, and its value is the next accumulator.
 */
export const reducePipeImpl: FormImpl = function* (ctx, node) {
    const { 0: lhs, 1: seedNode, 2: form } = node.children!;
    const iterable = yield* ctx.task.eval(lhs!, ctx, []);
    const iterator = yield* getIterator(
        ctx.addTraceback(undefined, lhs!.span, StackEntryKind.CONTROL_FLOW),
        iterable,
    );
    let acc = yield* ctx.task.eval(seedNode!, ctx, []);
    for (;;) {
        const item = yield* nextItem(ctx, iterator);
        if (item === Ellipsis) break;
        acc = yield* ctx.task.eval(
            form!,
            ctx.setScope(
                new Env(
                    [ctx.scope],
                    new Map<Identifier, any>([
                        ["it", item],
                        ["_", acc],
                    ]),
                ),
            ),
            [],
        );
    }
    return acc;
};

/**
 * `values |*> form`: replace each item with the form's value, evaluated with
 * `it` bound to the item. A Map keeps its keys and maps its entries' values; a
 * string maps to a list of the results, since they need not be characters.
 */
export const mapPipeImpl: FormImpl = function* (ctx, node) {
    const { 0: lhs, 1: form } = node.children!;
    const iterable = yield* ctx.task.eval(lhs!, ctx, []);
    // Collection in, same collection out (a string maps to a list, since
    // results need not be characters); any other iterable stays lazy.
    if (iterable instanceof Map) {
        const out = new Map();
        for (const { 0: key, 1: value } of iterable)
            out.set(key, yield* evalWithIt(ctx, form!, value));
        return out;
    }
    if (iterable instanceof Set) {
        const out = new Set();
        for (const item of iterable)
            out.add(yield* evalWithIt(ctx, form!, item));
        return out;
    }
    if (isArray(iterable) || typeof iterable === "string") {
        const out: any[] = [];
        for (const item of iterable)
            out.push(yield* evalWithIt(ctx, form!, item));
        return out;
    }
    return yield* lazyIterate(ctx, iterable, function* (item) {
        return yield* evalWithIt(ctx, form!, item);
    });
};

/**
 * Thrown by a `with` handler when `__exit__` suppresses an error. The tag's
 * extent ends when the body does, like a `try` handler's: a context captured in
 * the body (a generator created there, stepped afterwards) still carries this
 * handler, and it must decline then instead of presenting the error to
 * `__exit__` a second time and throwing `Suppress` to nowhere.
 */
class Suppress extends Signal {
    constructor(
        tag: ControlToken,
        readonly value: any,
    ) {
        super(tag);
    }
}

/**
 * `with manager ... end`, after Python's `with` -- and, because Backolon errors
 * are resumable, Scheme's dynamic-wind.
 *
 * The header is a manager expression; if it is an assignment or a bare name,
 * `__enter__`'s result is bound to that variable for the body's duration. For
 * the body's duration a catch-all handler is registered: when an error is
 * routed to it, `__exit__` is called with the error. A truthy verdict
 * suppresses the error and ends the `with` early with the verdict as its value;
 * a falsy one declines, leaving the error to propagate -- possibly to be
 * resumed by an outer handler, which lands execution back inside the body with
 * the `with` still in effect. An error that unwinds as a throw is offered to
 * `__exit__` the same way, unless the handler already presented it. On every
 * other exit -- normal completion, `break`/`continue`, an unsuppressed throw --
 * `__exit__` runs with `null`; non-error exits cannot be suppressed.
 */
export const withImpl: FormImpl = function* (ctx, node) {
    const { 0: header, 1: body } = node.children!;
    let manager: any;
    let target: CSTNode<any> | undefined;
    if (header!.type === "normal_assign") {
        target = header!.children![0];
        manager = yield* ctx.task.eval(header!.children![1]!, ctx, []);
    } else {
        manager = yield* ctx.task.eval(header!, ctx, []);
    }
    const enter = manager?.__enter__;
    const exit = manager?.__exit__;
    if (enter === undefined || exit === undefined)
        return yield* handleError(
            ctx,
            new BTypeError("backolon.operator.unary.wrong_type", [
                "with",
                manager,
            ]),
        );
    const entered = yield* callValue(ctx, enter, manager, [], true);
    if (target !== undefined) yield* destructure(ctx, target!, entered, true);
    const callExit = function* (c: Context, error: any) {
        return yield* callValue(c, exit, manager, [error], true);
    };
    const tag = new ControlToken("exit handler", "with block");
    const presented = new WeakSet<object>();
    const handler: TryCatchHandler = {
        cls: BaseBackolonError as TryCatchHandler["cls"],
        tag,
        handler: new Builtin(function* (h_ctx, injected) {
            const error = injected[0] as BaseBackolonError;
            if (!tag.alive) return yield* handleError(h_ctx, error);
            presented.add(error);
            const verdict = yield* callExit(h_ctx, error);
            if (yield* bool(h_ctx, verdict)) throw new Suppress(tag, verdict);
            return yield* handleError(h_ctx, error);
        }, BLOCK_SIG),
    };
    let result: any;
    try {
        try {
            result = yield* ctx.task.eval(body!, ctx.addHandler(handler), []);
        } finally {
            tag.extent.alive = false;
        }
    } catch (e) {
        if (e instanceof Suppress && e.tag === tag) return e.value;
        if (e instanceof BaseBackolonError) {
            // An error the handler already presented to __exit__ was
            // declined there; don't present it twice. Any other thrown
            // error is presented now, and a truthy verdict suppresses it.
            if (!presented.has(e)) {
                const verdict = yield* callExit(ctx, e);
                if (yield* bool(ctx, verdict)) return verdict;
            }
            throw e;
        }
        // A non-error exit (break/continue, a host throw): __exit__ runs
        // with null.
        yield* callExit(ctx, null);
        throw e;
    }
    yield* callExit(ctx, null);
    return result;
};

/**
 * `always @(names...) ... end`: reactive watchers. Only variable names can be
 * watched -- only `Env` can store watchers, and it stores them per name. The
 * body runs once at registration, then again whenever any watched name is
 * assigned (watchers fire on assignment, not on `let`). The watchers are
 * registered after the first run, so the body's own assignments during it don't
 * retrigger it. The value is the first run's value.
 */
export const alwaysImpl: FormImpl = function* (ctx, node) {
    const { 0: watched, 1: body } = node.children!;
    const forms = watched!.children![0]!.children!;
    const names: Identifier[] = [];
    for (const form of forms) {
        if (form.type !== "name")
            return yield* handleError(
                ctx,
                new BTypeError("backolon.always.not_a_name", [form]),
            );
        names.push(leafText(form));
    }
    const result = yield* ctx.task.eval(body!, ctx, []);
    const watcher = new Builtin(function* (ctx2) {
        yield* ctx2.task.eval(body!, ctx2.setScope(ctx.scope), []);
    }, NO_ARGS_SIG);
    // TODO: should return the cancel handle?
    for (const name of names) ctx.scope.watch(name, watcher);
    return result;
};

/**
 * A parameter's name, kind, and wrapper whitelist, from the chain of prefix
 * markers on it: a backtick makes it a macro parameter, a caret a block
 * parameter, and an ampersand whitelists the argument's reference wrapper (see
 * {@link SignatureParam.wrappers}), so the callee receives the reference the
 * argument denotes instead of its value. The chain ends at the parameter's
 * name.
 */
const paramPrefix = (
    node: CSTNode<any>,
): {
    name: Identifier;
    kind: ParamKind;
    wrappers?: WrapperClass[];
} | null => {
    let kind: ParamKind = "normal";
    let wrappers: WrapperClass[] | undefined;
    let n = node;
    while (
        n.type === "quote" ||
        n.type === "super_or_block" ||
        n.type === "ref"
    ) {
        // Each marker wraps exactly the rest of the chain: bare `^` (the
        // super proxy) and `^.name` are expressions, not parameters.
        if (n.children?.length !== 1) return null;
        if (n.type === "quote") kind = "macro";
        else if (n.type === "super_or_block") kind = "block";
        else (wrappers ??= []).push(RefWrapper);
        n = n.children![0]!;
    }
    if (n.type !== "name") return null;
    return { name: leafText(n), kind, wrappers };
};

/**
 * The offending leaf of a destructuring pattern, or null when every leaf is an
 * assignable target: a name, an `@member`/`^member` form, a member chain, or a
 * nested collection pattern of those. Prefix flags (macro backtick, ref `&`,
 * splats) have no meaning on a pattern leaf, so they are rejected here rather
 * than failing obscurely when the pattern is distributed.
 */
const badPatternLeaf = (node: CSTNode<any>): CSTNode<any> | null => {
    switch (node.type) {
        case "name":
        case "indexing":
        case "par_exp":
            return null;
        case "this":
        case "super_or_block":
            return memberNameOf(node) === undefined ? node : null;
        case "collection": {
            for (const item of node.children!) {
                const bad =
                    item.type === "kw"
                        ? badPatternLeaf(item.children![1]!)
                        : item.type === "collection_shorthand"
                          ? badPatternLeaf(item.children![0]!)
                          : badPatternLeaf(item);
                if (bad) return bad;
            }
            return null;
        }
        default:
            return node;
    }
};

/**
 * A parameter's target: an ordinary (possibly flagged) name, a this form
 * (`fn(@x)` assigns the argument to `@x`, keyword name `x`), or a collection
 * destructuring pattern (`fn([a, b])`, ``fn([`x:])``), which has no keyword
 * name and gets an internal placeholder. Flags cannot wrap a pattern:
 * ``fn(`[a])``, `fn(&[a])`, and `fn(^[a])` are not parameters (and `^x` alone
 * stays a block parameter, so there is no super parameter form; `^x` targets
 * live inside patterns, `fn([^x])`).
 */
const paramTarget = (
    node: CSTNode<any>,
): {
    name: Identifier;
    kind: ParamKind;
    wrappers?: WrapperClass[];
    pattern?: CSTNode<any>;
} | null => {
    if (node.type === "collection") {
        if (badPatternLeaf(node)) return null;
        return { name: gensym("$pattern"), kind: "normal", pattern: node };
    }
    if (node.type === "this") {
        const name = memberNameOf(node);
        if (name === undefined) return null;
        return { name, kind: "normal", pattern: node };
    }
    return paramPrefix(node);
};

function* signatureFromParams(
    ctx: Context,
    argsNode: CSTNode<any>,
    closureEnv: Env,
): TaskGen<Signature> {
    const head: Identifier[] = [];
    const tail: Identifier[] = [];
    const byName: Record<Identifier, SignatureParam> = {};
    let posRest: Identifier | undefined;
    let kwRest: Identifier | undefined;
    let seenSplat = false;
    const positional = (name: Identifier, param: SignatureParam) => {
        byName[name] = param;
        (seenSplat ? tail : head).push(name);
    };
    function* target(
        node: CSTNode<any>,
        allowPattern = true,
    ): TaskGen<NonNullable<ReturnType<typeof paramTarget>>> {
        const parsed = paramTarget(node);
        if (parsed && (allowPattern || parsed.pattern === undefined))
            return parsed;
        return yield* handleError(
            ctx.addTraceback(undefined, node.span, StackEntryKind.PARAMETER),
            new BSyntaxError("backolon.call.bad_parameter", [node]),
        );
    }
    for (const paramNode of argsNode.children!) {
        const { 0: first, 1: second } = paramNode.children ?? [];
        switch (paramNode.type) {
            case "name":
            case "quote":
            case "super_or_block":
            case "ref":
            case "this":
            case "collection": {
                const { name, kind, wrappers, pattern } =
                    yield* target(paramNode);
                positional(name, { kind, wrappers, pattern });
                break;
            }
            case "normal_assign": {
                const { name, kind, wrappers, pattern } = yield* target(first!);
                positional(name, {
                    kind,
                    wrappers,
                    pattern,
                    opt: true,
                    defaultForm: second!,
                });
                break;
            }
            case "splat": {
                const { name, kind, wrappers } = yield* target(first!, false);
                if (posRest)
                    return yield* handleError(
                        ctx.addTraceback(
                            name,
                            first!.span,
                            StackEntryKind.PARAMETER,
                        ),
                        new BSyntaxError("backolon.call.duplicate_argument", [
                            first,
                        ]),
                    );
                // The splat's operand may itself carry a kind prefix:
                // ...`rest collects the argument forms, ...^rest a block
                // per argument.
                posRest = name;
                byName[posRest] = { kind, wrappers };
                seenSplat = true;
                break;
            }
            case "splat_kw": {
                const { name, kind, wrappers } = yield* target(first!, false);
                if (kwRest)
                    return yield* handleError(
                        ctx.addTraceback(
                            name,
                            first!.span,
                            StackEntryKind.PARAMETER,
                        ),
                        new BSyntaxError("backolon.call.duplicate_argument", [
                            first,
                        ]),
                    );
                kwRest = name;
                byName[kwRest] = { kind, wrappers };
                break;
            }
            case "kw":
            case "pattern_options": {
                // `name: [options]` or `name: [options] = default`; the
                // target may also be a pattern or this form.
                const { name, kind, wrappers, pattern } = yield* target(first!);
                let mapping = second!;
                let defaultForm: CSTNode<any> | undefined;
                if (mapping.type === "normal_assign") {
                    defaultForm = mapping.children![1]!;
                    mapping = mapping.children![0]!;
                }
                if (mapping.type !== "collection")
                    return yield* handleError(
                        ctx.addTraceback(
                            name,
                            mapping.span,
                            StackEntryKind.PARAMETER,
                        ),
                        new BSyntaxError(
                            "backolon.eval.cst_type_not_runnable",
                            [mapping],
                        ),
                    );
                const options: Record<Identifier, CSTNode<any>> = {};
                for (const item of mapping.children!) {
                    if (item.type !== "kw")
                        return yield* handleError(
                            ctx.addTraceback(
                                name,
                                item.span,
                                StackEntryKind.PARAMETER,
                            ),
                            new BSyntaxError(
                                "backolon.eval.cst_type_not_runnable",
                                [item],
                            ),
                        );
                    options[yield* collectionKey(ctx, item.children![0]!)] =
                        item.children![1]!;
                }
                positional(name, {
                    kind,
                    wrappers,
                    pattern,
                    opt: defaultForm !== undefined,
                    defaultForm,
                    options,
                });
                break;
            }
            default:
                return yield* handleError(
                    ctx.addTraceback(
                        undefined,
                        paramNode.span,
                        StackEntryKind.PARAMETER,
                    ),
                    new BSyntaxError("backolon.call.bad_parameter", [
                        paramNode,
                    ]),
                );
        }
    }
    return { byName, head, tail, closureEnv, posRest, kwRest };
}

/**
 * The docstring of a lambda body, Python-style: if the body's first statement
 * is a literal string with no interpolations, it is evaluated (it is pure, so
 * this has no effect beyond producing the string) and becomes the lambda's
 * docstring. The string is not removed from the body.
 */
export function* lambdaDocstring(
    ctx: Context,
    body: CSTNode<any>,
): TaskGen<string | undefined> {
    // unwrap the body wrappers to the first statement: body_exprs, then
    // optionally a do block's body_exprs, then optionally the statement list
    let first = body.children?.[0];
    if (first?.type === "do") first = first.children?.[0]?.children?.[0];
    if (first?.type === "exprs") first = first.children?.[0];
    if (
        first?.type === "r_string" ||
        (first?.type === "i_string" && allPartsPure(ctx, first))
    )
        return yield* ctx.task.eval(first, ctx, []);
    return undefined;
}

/**
 * `fn(params) ... end`: a Lambda over the body, closing over the current
 * environment, with the declared signature (whose defaults evaluate in a scope
 * over this environment, per the signature's closure env). A literal string as
 * the body's first statement is the lambda's docstring.
 */
export const fnImpl: FormImpl = function* (ctx, node) {
    const { 0: argsNode, 1: body } = node.children!;
    const signature = yield* signatureFromParams(ctx, argsNode!, ctx.scope);
    const doc = yield* lambdaDocstring(ctx, body!);
    return new Lambda(
        body!,
        ctx.scope,
        ctx.task.vm,
        signature,
        doc,
        (patternCtx, pattern, value) =>
            destructure(patternCtx, pattern, value, true),
    );
};

/**
 * `try ... catch ... else ... finally ... end`.
 *
 * Each `catch` becomes a handler on the context the body is evaluated with: its
 * guard form evaluates (now, in the current environment) to the error class it
 * catches -- no guard catches every Backolon error -- and its body becomes a
 * block, which is how the error machinery calls handlers. Errors routed through
 * `handleError` inside the body resume at their site with the handler's value;
 * an error that unwinds to here as a throw is matched against the same
 * handlers, and the handler's value becomes the try's. The `else` body runs,
 * and supplies the value, only when the body completes without an error
 * escaping or being thrown; the `finally` body always runs, with the try's own
 * handlers out of scope.
 */
export const trycatchImpl: FormImpl = function* (ctx, node) {
    const children = node.children!;
    const body = children[0]!;
    let elseBody: CSTNode<any> | undefined;
    let finallyBody: CSTNode<any> | undefined;
    const handlers: TryCatchHandler[] = [];
    const tag = new ControlToken("try handler", "try block");
    for (let i = 1; i < children.length; i++) {
        const child = children[i]!;
        if (child.type === "trycatch_else") {
            elseBody = child.children![0];
        } else if (child.type === "trycatch_finally") {
            finallyBody = child.children![0];
        } else if (child.type === "trycatch_handler") {
            const parts = child.children!;
            let cls: TryCatchHandler["cls"] =
                BaseBackolonError as TryCatchHandler["cls"];
            let name: Identifier | undefined;
            if (parts.length > 1) {
                // `catch e = Guard ...` binds the error to a name in the
                // handler block; `catch Guard ...` only selects by class.
                let guardForm = parts[0]!;
                if (guardForm.type === "normal_assign") {
                    name = leafText(guardForm.children![0]!);
                    guardForm = guardForm.children![1]!;
                }
                const guard = yield* ctx.task.eval(guardForm, ctx, []);
                if (
                    typeof guard !== "function" ||
                    (guard !== BaseBackolonError &&
                        !issubclass(guard, BaseBackolonError))
                )
                    return yield* handleError(
                        ctx,
                        new BTypeError("backolon.trycatch.invalid_guard", [
                            guard,
                        ]),
                    );
                cls = guard as TryCatchHandler["cls"];
            }
            handlers.push({
                cls,
                handler: new Block([last(parts)], ctx.scope),
                tag,
                name,
            });
        }
    }
    // First handler in source order is checked first, and the handler list
    // is walked from the head, so register in reverse.
    let guarded = ctx;
    for (let i = handlers.length - 1; i >= 0; i--)
        guarded = guarded.addHandler(handlers[i]!);
    let result: any = null;
    try {
        let completed = false;
        let thrown: unknown;
        let didThrow = false;
        try {
            result = yield* ctx.task.eval(body, guarded, []);
            completed = true;
        } catch (e) {
            thrown = e;
            didThrow = true;
        } finally {
            tag.extent.alive = false;
        }
        if (didThrow) {
            const e = thrown;
            if (e instanceof Handled && e.tag === tag) {
                result = e.value;
            } else if (!(e instanceof Signal)) {
                const match = handlers.find((h) => e instanceof h.cls);
                if (!match) throw e;
                result = yield* runThrownHandler(
                    ctx,
                    match,
                    e as BaseBackolonError,
                );
            } else throw e;
        }
        if (completed && elseBody !== undefined)
            result = yield* ctx.task.eval(elseBody, ctx, []);
    } finally {
        if (finallyBody !== undefined)
            yield* ctx.task.eval(finallyBody, ctx, []);
    }
    return result;
};

/** `value -> target`: an assignment with the value on the left. */
export const assignRevImpl: FormImpl = function* (ctx, node) {
    const { 0: valueNode, 1: targetNode } = node.children!;
    return yield* assignOrDestructure(ctx, targetNode!, valueNode!);
};

/** Flatten a captured pattern tree into its references, in order. */
const flattenCaptured = (captured: CapturedTarget, refs: Ref[]) => {
    if (instanceofBypassingSymbolHasInstance(captured, Ref)) {
        refs.push(captured);
    } else if (isArray(captured)) {
        for (const item of captured) flattenCaptured(item, refs);
    } else {
        for (const item of objectValues(captured)) flattenCaptured(item, refs);
    }
};

/**
 * Declare a `let`'s bindings in the current environment: each binding's value
 * is destructured into its pattern, declaring the pattern's names; a bare
 * binding initializes to `null`. Only a name or a destructuring pattern can be
 * declared. Returns the last binding's value and the references declared, in
 * declaration order (captured from the patterns once they exist).
 */
function* declareBindings(
    ctx: Context,
    bindings: CSTNode<any>,
): TaskGen<{ value: any; refs: Ref[] }> {
    let result: any = null;
    const refs: Ref[] = [];
    for (const binding of bindings.children!) {
        // Error recovery can leave a BAD node where a binding should be
        // (an unterminated value, say): evaluating it raises the syntax
        // error it marks instead of assuming a pattern child exists.
        if (binding.type === "BAD") yield* ctx.task.eval(binding, ctx, []);
        if (binding.type === "name") {
            const name = leafText(binding);
            yield* ctx.scope.addG(name, null, ctx);
            refs.push(new NameRef(ctx.scope, name));
            result = null;
        } else {
            const { 0: pattern, 1: valueNode } = binding.children!;
            if (
                pattern!.type !== "name" &&
                currentModule(ctx)!.grammar[pattern!.type]?.destructure ===
                    undefined
            )
                return yield* handleError(
                    ctx,
                    new BTypeError("backolon.variable.invalid_declaration", [
                        pattern,
                    ]),
                );
            result = yield* ctx.task.eval(valueNode!, ctx, []);
            yield* destructure(ctx, pattern!, result, true);
            flattenCaptured(yield* captureTarget(ctx, pattern!), refs);
        }
    }
    return { value: result, refs };
}

/**
 * A simple `let`: declares its bindings in the current environment (blocks do
 * not create scopes) and evaluates to the last binding's value, wrapped with
 * the declared references so `export let x = 1` can export what was declared.
 * (A `let ... in ...` evaluates to its body and is not exportable this way.)
 */
export const simpleLetImpl: FormImpl = function* (ctx, node) {
    const { value, refs } = yield* declareBindings(ctx, node.children![0]!);
    return new LetWrapper(refs, value, ctx);
};

/**
 * A `let ... in ... end`: declares its bindings like a simple `let`, then
 * evaluates the body in the same environment; the body is the let's value.
 * However, unlike a simple `let`, the variables only exist for the duration of
 * the body.
 */
export const letBlockImpl: FormImpl = function* (ctx, node) {
    const { 0: bindings, 1: body } = node.children!;
    const newCtx = ctx.setScope(new Env([ctx.scope]));
    yield* declareBindings(newCtx, bindings!);
    return new TailCall(body!, newCtx.scope, newCtx);
};

/**
 * A named `let` block -- `let (again) x = a, [p, q] = b in body end` desugars
 * to a recursive function whose parameters are the let's bindings and whose
 * body is the let's body, called with the bindings' initial values. Calling the
 * name inside the body re-enters the body with new values; falling off the end
 * of the body exits with the body's value. (So the loop call is an ordinary
 * call, with an ordinary recursive function's stack profile, and the loop
 * inherits that, exactly like the equivalent hand-written recursive function
 * would.)
 *
 * The initial values are the first call's arguments, so -- as in Scheme's named
 * let -- they are evaluated in the enclosing environment. A destructuring
 * binding cannot be a parameter, so it becomes a generated parameter (its name
 * is unspellable in source: `$` starts no identifier) and the body is prefixed
 * with a `let` that destructures it afresh each iteration.
 */
export const letLoopImpl: FormImpl = function* (ctx, node) {
    const { 0: nameNode, 1: block } = node.children!;
    const { 0: header, 1: body } = block!.children!;
    const head: Identifier[] = [];
    const byName: Record<Identifier, SignatureParam> = {};
    const inits: (CSTNode<any> | null)[] = [];
    const prelude: CSTNode<any>[] = [];
    for (let i = 0; i < header!.children!.length; i++) {
        const binding = header!.children[i]!;
        if (binding.type === "BAD") yield* ctx.task.eval(binding, ctx, []);
        if (binding.type === "name") {
            const name = leafText(binding);
            head.push(name);
            byName[name] = { kind: "normal" };
            inits.push(null);
            continue;
        }
        const { 0: pattern, 1: valueNode } = binding.children!;
        inits.push(valueNode!);
        if (pattern!.type === "name") {
            const name = leafText(pattern!);
            head.push(name);
            byName[name] = { kind: "normal" };
        } else {
            const temp = "$__loop" + i;
            head.push(temp);
            byName[temp] = { kind: "normal" };
            prelude.push(
                new CSTNode(binding.span, binding.type, [
                    pattern!,
                    new CSTNode(binding.span, "name", [], false, null, temp),
                ]),
            );
        }
    }
    const loopName = leafText(nameNode!);
    const loopEnv = new Env([ctx.scope]);
    const bodyForm =
        prelude.length === 0
            ? body!
            : new CSTNode(node.span, "exprs", [
                  new CSTNode(node.span, "simple_let", [
                      new CSTNode(node.span, "let_header", prelude),
                  ]),
                  ...body!.children!,
              ]);
    const lambda = new Lambda(bodyForm, loopEnv, ctx.task.vm, {
        head,
        tail: [],
        byName,
    } satisfies Signature).internal();
    lambda.name = loopName;
    loopEnv.add(loopName, lambda);
    const values: any[] = [];
    for (const init of inits)
        values.push(init === null ? null : yield* ctx.task.eval(init, ctx, []));
    return yield* callValue(ctx, lambda, undefined, values, true);
};

/**
 * `&target`: the reference the target denotes, as a plain value -- stored,
 * passed and returned like any other value, and never read implicitly.
 */
export const refImpl: FormImpl = function* (ctx, node) {
    return yield* nodeToRef(ctx, node.children![0]!);
};

/**
 * `*ref`: the location a reference value denotes, in the same wrapper a
 * location-producing form evaluates to -- so a value position reads it, and an
 * assignment target position writes through it.
 */
export const derefImpl: FormImpl = function* (ctx, node) {
    const operand = yield* ctx.task.eval(node.children![0]!, ctx, []);
    if (!(operand instanceof Ref))
        return yield* handleError(
            ctx,
            new BTypeError("backolon.operator.unary.wrong_type", [
                "*",
                operand,
            ]),
        );
    return new RefWrapper(operand as Ref, ctx);
};

/**
 * `\name ...`: a reader macro is ordinary grammar -- the alternative that
 * matched already parsed the macro's own syntax into a child form, whose rule
 * carries the run handler. Forward to that child like any other form.
 */
export const readerMacroImpl: FormImpl = function* (ctx, node) {
    const child = (node.children ?? []).filter((c) => c.type !== null).at(-1);
    if (!child)
        return yield* handleError(
            ctx,
            new BTypeError("backolon.eval.cst_type_not_runnable", [node]),
        );
    return new TailCall(child, ctx.scope, ctx);
};

import type { CSTNode } from "@r47onfire/nebula";
import { BTypeError } from "../errors/classes";
import type { Context, TaskGen } from "../runtime";
import { callValue } from "../runtime/call";
import { handleError } from "../runtime/trycatch";
import { prototypeDefaults, unboundMethod, type Identifier } from "../utils";
import {
    Builtin,
    NativelyCallable,
    NO_ARGS_SIG,
    ONE_ARG_SIG,
    Signature,
    SIGNATURE,
    TWO_ARGS_SIG,
} from "./builtin_function";
import { NotImplemented } from "./no_truth_value";
import { Ref } from "./ref";
import { LetWrapper, RefWrapper, Wrapper } from "./wrapper";

/** A class of wrappers, as threaded through the evaluation context. */
export type WrapperClass = abstract new (...args: any[]) => Wrapper;

/**
 * A duck-typed callable: its `__call__` is another Callable. Layers wrap layers
 * until a native implementation (a {@link NativelyCallable}) bottoms the chain
 * out; the signature a call is bound against is that bottom implementation's
 * own, read under {@link SIGNATURE}.
 */
export interface CallableObject<P extends Signature, R = unknown> {
    __call__: Callable<P, R>;
}

/**
 * A duck-typed constructible: its `__new__` is another Callable, which makes
 * and returns an instance of it, Python-style. Construction is a call to
 * `__new__` with the constructible itself as `this` (see constructValue).
 * Importing Backolon monkey-patches a default `__new__` into
 * `Function.prototype`, so every function is constructible; a class-like
 * callable shadows it with its own `__new__` and need not be callable at all.
 */
export interface ConstructibleObject<P extends Signature, R = unknown> {
    __new__: Callable<P, R>;
}

/**
 * Anything that can be called through callValue: either a duck-typed object
 * whose `__call__` is another Callable, or a {@link NativelyCallable} wrapping
 * a real function. A raw Javascript function is not Callable by itself, but
 * importing Backolon monkey-patches a `__call__` implementation into
 * `Function.prototype`.
 */
export type Callable<P extends Signature<any> = Signature<never>, R = unknown> =
    CallableObject<P, R> | NativelyCallable<P, R>;

export interface NoncommutativeMathable {
    __add__: Callable<typeof ONE_ARG_SIG, any>;
    __sub__: Callable<typeof ONE_ARG_SIG, any>;
    __mul__: Callable<typeof ONE_ARG_SIG, any>;
    __div__: Callable<typeof ONE_ARG_SIG, any>;
    __matmul__?: Callable<typeof ONE_ARG_SIG, any>;
    __pow__?: Callable<typeof ONE_ARG_SIG, any>;
    __mod__?: Callable<typeof ONE_ARG_SIG, any>;
    __and__?: Callable<typeof ONE_ARG_SIG, any>;
    __or__?: Callable<typeof ONE_ARG_SIG, any>;
    __xor__?: Callable<typeof ONE_ARG_SIG, any>;
    __shl__?: Callable<typeof ONE_ARG_SIG, any>;
    __shr__?: Callable<typeof ONE_ARG_SIG, any>;
}
export interface Negateable {
    __neg__: Callable<typeof NO_ARGS_SIG, any>;
}
export interface Absable {
    __abs__: Callable<typeof NO_ARGS_SIG, any>;
}

export interface Sized {
    __len__: Callable<typeof NO_ARGS_SIG, number | typeof NotImplemented>;
}

export interface Container {
    __contains__: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
}

export interface Iterable {
    __iter__: Callable<typeof NO_ARGS_SIG, Iterator>;
}
export interface Iterator {
    __next__: Callable<Signature<["send"], never, [], never>, any>;
}

/** A value whose items can be read and written with `x.(key)` access. */
export interface Subscriptable {
    __getitem__: Callable<typeof ONE_ARG_SIG, any>;
    __setitem__: Callable<typeof TWO_ARGS_SIG, void>;
}

export interface Nameable {
    __set_name__: Callable<typeof ONE_ARG_SIG, void>;
}

export interface Boring {
    /**
     * True if the object is "boring" and should not be tracked for datum labels
     * by `repr()`. Either a plain boolean, or a zero-argument method returning
     * one, for types where boringness depends on the instance (interned symbols
     * are boring, uninterned ones are not). The default on Object.prototype is
     * false, so values are not considered boring until they explicitly opt in.
     */
    __boring__: boolean | Callable<typeof NO_ARGS_SIG, boolean>;
}

/** A value that can turn itself into a string, e.g. for interpolation. */
export interface Stringable {
    __str__: Callable<typeof NO_ARGS_SIG, string>;
}

export interface HasRepr {
    /**
     * The unambiguous form of the value, as `repr()` returns it. Container
     * implementations format their elements by calling `repr()` back, so shared
     * and cyclic structure gets datum labels.
     */
    __repr__: Callable<typeof NO_ARGS_SIG, string>;
}

export interface Mathable extends NoncommutativeMathable {
    __radd__: Callable<typeof ONE_ARG_SIG, any>;
    __rsub__: Callable<typeof ONE_ARG_SIG, any>;
    __rmul__: Callable<typeof ONE_ARG_SIG, any>;
    __rdiv__: Callable<typeof ONE_ARG_SIG, any>;
    __rmatmul__?: Callable<typeof ONE_ARG_SIG, any>;
    __rpow__?: Callable<typeof ONE_ARG_SIG, any>;
    __rmod__?: Callable<typeof ONE_ARG_SIG, any>;
    __rand__?: Callable<typeof ONE_ARG_SIG, any>;
    __ror__?: Callable<typeof ONE_ARG_SIG, any>;
    __rxor__?: Callable<typeof ONE_ARG_SIG, any>;
    __rshl__?: Callable<typeof ONE_ARG_SIG, any>;
    __rshr__?: Callable<typeof ONE_ARG_SIG, any>;
}

export interface Invertable {
    __invert__: Callable<typeof NO_ARGS_SIG, any>;
}

export interface Comparable {
    __lt__?: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
    __gt__?: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
    __le__?: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
    __ge__?: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
    __eq__?: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
    __ne__?: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
}

export function* bool(ctx: Context, value: any): TaskGen<boolean> {
    // for speed
    if (typeof value === "boolean") return value;
    const method = value?.__bool__;
    if (!method) return !!value; // only happens for null and undefined
    let res = yield* callValue(ctx, method, value, [], true);
    if (res === NotImplemented) res = (yield* length(ctx, value)) > 0;
    if (res === NotImplemented) res = true;
    if (typeof res !== "boolean")
        res = yield* bool(
            ctx,
            yield* handleError(
                ctx,
                new BTypeError("backolon.eval.not_a_boolean", [value, res]),
            ),
        );
    return res as boolean;
}

export function* length(ctx: Context, value: any): TaskGen<number> {
    const method = value?.__len__;
    if (!method)
        return yield* handleError(
            ctx,
            new BTypeError("backolon.eval.no_length", [value]),
        );
    let res = yield* callValue(ctx, method, value, [], true);
    if (typeof res === "bigint") res = Number(res);
    if (typeof res !== "number")
        return yield* handleError(
            ctx,
            new BTypeError("backolon.eval.bad_length", [value, res]),
        );
    return res as number;
}

/**
 * The string form of a value: its `__str__`, as string interpolation uses. The
 * default `__str__` is the host conversion, so numbers, booleans, null and
 * plain objects stringify as Javascript would; a value with its own `__str__`
 * decides for itself. A `__str__` that returns a non-string is host-converted
 * in turn, so returning a number or symbol works, but returning an object does
 * not (you'll just get the infamous "[object Object]").
 */
export function* str(ctx: Context, value: any): TaskGen<string> {
    const result = yield* callValue(
        ctx,
        (Object(value) as Stringable).__str__,
        value,
        [],
        true,
    );
    return typeof result === "string" ? result : String(result);
}

/**
 * The identifier a computed key stands for where only a string or symbol key
 * can go (a plain-object entry, a keyword argument): a string or symbol is
 * itself, anything else is `__str__`ified -- so a number keys by its digits and
 * an object by its `__str__` form, not Javascript's `[object Object]` unless
 * that is what its `__str__` says.
 */
export function* identifierKey(ctx: Context, key: any): TaskGen<Identifier> {
    return typeof key === "string" || typeof key === "symbol"
        ? key
        : yield* str(ctx, key);
}

/**
 * Runs a binary method handler on the two left and right objects, by first
 * trying `left.__op__(right)` and then `right.__rop__(left)` and throwing if
 * neither exists or returns a valid value.
 */
export function* runBinaryMethod(
    ctx: Context,
    op: string,
    left: any,
    right: any,
) {
    const method = `__${op}__`;
    const reflectedMethod = `__r${op}__`;

    let result = left?.[method]
        ? yield* callValue(ctx, left[method], left, [right], true)
        : NotImplemented;
    if (result !== NotImplemented) return result;
    result = right?.[reflectedMethod]
        ? yield* callValue(ctx, right[reflectedMethod], right, [left], true)
        : NotImplemented;
    if (result !== NotImplemented) return result;
    return yield* handleError(
        ctx,
        new BTypeError("backolon.operator.binary.incompatible_types", [
            op,
            left,
            right,
        ]),
    );
}

export type ComparisonOp = "lt" | "gt" | "le" | "ge" | "eq" | "ne";

const comparsonMirrors: Record<ComparisonOp, ComparisonOp> = {
    lt: "gt",
    gt: "lt",
    le: "ge",
    ge: "le",
    eq: "eq",
    ne: "ne",
};

const orderingMethodNames: ComparisonOp[] = ["lt", "gt", "le", "ge"];

/**
 * Whether the value's type defines any ordering method of its own, as opposed
 * to inheriting the Object.prototype defaults.
 */
const hasOrderingMethod = (obj: any): boolean =>
    obj !== null &&
    obj !== undefined &&
    orderingMethodNames.some(
        (name, _, __, dunder = `__${name}__`) =>
            obj[dunder] !== undefined &&
            unboundMethod(obj[dunder]) !== (Object.prototype as any)[dunder],
    );

const safePrototypeOf = (value: any): object | null =>
    value === null || value === undefined
        ? null
        : Reflect.getPrototypeOf(Object(value));

/**
 * Whether the right's prototype is strictly below the left's prototype in the
 * prototype chain.
 */
const rightIsSubclass = (left: any, right: any): boolean => {
    const leftProto = safePrototypeOf(left);
    const rightProto = safePrototypeOf(right);
    if (leftProto === null || rightProto === null || leftProto === rightProto) {
        return false;
    }
    for (
        let p = Reflect.getPrototypeOf(rightProto);
        p !== null;
        p = Reflect.getPrototypeOf(p)
    ) {
        if (p === leftProto) return true;
    }
    return false;
};

/**
 * Runs a comparison: `left <op> right`.
 *
 * A comparison's reflected form is the mirrored method on the right operand
 * (`__gt__` for `__lt__`, `__eq__` for itself), and it goes first when the
 * right operand's type is a subclass of the left's.
 */
export function* compare(
    ctx: Context,
    left: any,
    right: any,
    op: ComparisonOp,
): TaskGen<boolean> {
    const mirror = comparsonMirrors[op];
    for (const { 0: obj, 1: name, 2: arg } of rightIsSubclass(left, right)
        ? [
              [right, mirror, left],
              [left, op, right],
          ]
        : [
              [left, op, right],
              [right, mirror, left],
          ]) {
        const method = obj?.[`__${name}__`];
        if (!method) continue;
        const result = yield* callValue(ctx, method, obj, [arg], true);
        if (result !== NotImplemented) return yield* bool(ctx, result);
    }
    // Default eq / ne
    if (op === "eq" || op === "ne") return (left === right) === (op === "eq");
    if (!hasOrderingMethod(left) && !hasOrderingMethod(right)) {
        return yield* handleError(
            ctx,
            new BTypeError("backolon.operator.compare.unorderable", [
                left,
                right,
            ]),
        );
    }
    return yield* handleError(
        ctx,
        new BTypeError("backolon.operator.compare.wrong_type", [
            op,
            left,
            right,
        ]),
    );
}

/**
 * Used by {@link None}. Every argument, positional and keyword, is lazy so a
 * call on a short-circuited chain evaluates nothing.
 */
export const LAZY_ARGUMENTS_SIG: Signature<[], "arguments", [], "kwargs"> = {
    head: [],
    tail: [],
    posRest: "arguments",
    kwRest: "kwargs",
    byName: {
        arguments: { kind: "macro" },
        kwargs: { kind: "macro" },
    },
};

/**
 * A dead reference used as an intermediary in a `?.` chain to denote once a
 * link's base was null or undefined. The chain is dead, and everything done
 * through it -- reads, writes, calls, deletions -- must quietly do nothing
 * instead of crashing.
 *
 * A None is a {@link Ref} like any other, so it can be captured with `&`,
 * stored, and returned without evaporating. Reading it via `__get__` gives the
 * null or undefined it wraps. Writing it (via `__set__`, which is lazy)
 * discards the write and returns the None itself, so an assignment through the
 * chain never evaluates the right-hand side. Calling it is likewise lazy and
 * returns the None itself, so a call on the chain evaluates no arguments and
 * the chain stays dead for the next link.
 */
export class None
    extends Ref
    implements CallableObject<typeof LAZY_ARGUMENTS_SIG, None>
{
    declare hasThis: false;
    declare this_: undefined;
    constructor(
        /** The null or undefined the dead chain started from. */
        readonly value: null | undefined,
    ) {
        super();
    }
    /**
     * Unlike {@link Ref}'s, None is not duck-typed, so it goes by the usual
     * instanceof check by setting this to `undefined` at runtime.
     */
    static override [Symbol.hasInstance] = undefined as any as (
        x: unknown,
    ) => x is None;
    *get(): TaskGen<any> {
        return this.value;
    }
    /** A computed write (compound assignment, destructuring) is discarded. */
    *set(): TaskGen<void> {}
    override *assign(): TaskGen<any> {
        return this;
    }
    /** Deletion is discarded too. */
    override *del(): TaskGen<void> {}
    /** Calls are discarded as well: everything lazy, returns the None. */
    declare __call__: Builtin<typeof LAZY_ARGUMENTS_SIG, None>;
    declare __bool__: Builtin<typeof NO_ARGS_SIG, boolean>;
    static {
        prototypeDefaults(this, {
            hasThis: false,
            this_: undefined,
            __call__: new Builtin(function (this: None) {
                return this;
            }, LAZY_ARGUMENTS_SIG),
            __bool__: new Builtin(() => false, NO_ARGS_SIG),
        });
    }
}

/**
 * The wrapper a dot expression produces around a {@link None}, as it produces a
 * {@link RefWrapper} around any other reference: evaluation reads it (its
 * unwrap is the None's `__get__`, so a plain read of the chain yields the
 * wrapped null or undefined), while the assignment machinery resolves it back
 * to the None inside.
 */
export class NoneWrapper extends RefWrapper {
    constructor(none: None, ctx?: Context) {
        super(none, ctx);
    }
}

/**
 * Evaluate a target form and return the reference it denotes: the form is
 * evaluated whitelisting every wrapper, and the result must denote a reference
 * (see {@link Ref}). Anything else is not an assignment target.
 */
export function* nodeToRef(
    ctx: Context,
    targetNode: CSTNode<any>,
): TaskGen<Ref> {
    let resolved = yield* ctx.task.eval(targetNode, ctx, [Wrapper]);
    for (;;) {
        if (resolved instanceof RefWrapper) resolved = resolved.ref;
        // A let that declared one location denotes that location.
        if (resolved instanceof LetWrapper && resolved.refs.length === 1)
            resolved = resolved.refs[0];
        if (resolved instanceof Ref) return resolved as Ref;
        resolved = yield* handleError(
            ctx,
            new BTypeError("backolon.variable.invalid_assignment", [resolved]),
        );
    }
}

/**
 * Assign the right-hand side form to a target form: evaluate the target,
 * convert it to a {@link Ref}, and then set it.
 *
 * @returns The assigned value.
 */
export function* directAssign(
    ctx: Context,
    targetNode: CSTNode<any>,
    valueNode: CSTNode<any>,
): TaskGen<any> {
    const ref = yield* nodeToRef(ctx, targetNode);
    return yield* callValue(ctx, ref.__set__, ref, [valueNode], false);
}

/**
 * Delete the location a target form denotes: evaluate the target, convert it to
 * a {@link Ref}, and delete through the reference's `__del__`.
 */
export function* deleteRef(
    ctx: Context,
    targetNode: CSTNode<any>,
): TaskGen<void> {
    const ref = yield* nodeToRef(ctx, targetNode);
    yield* callValue(ctx, ref.__del__, ref, [], true);
}

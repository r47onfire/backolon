import type { CSTNode } from "@r47onfire/nebula";
import { BNameError, BTypeError } from "../errors/classes";
import type { Context, Env, TaskGen } from "../runtime";
import { callValue } from "../runtime/call";
import { handleError } from "../runtime/trycatch";
import {
    Builtin,
    NativelyCallable,
    NO_ARGS_SIG,
    ONE_ARG_SIG,
    Signature,
    SIGNATURE,
} from "./builtin_function";
import { Wrapper } from "./wrapper";

export const NotImplemented = Symbol("NotImplemented");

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

export interface Nameable {
    __set_name__: Callable<typeof ONE_ARG_SIG, void>;
}

/** A value that can turn itself into a string, e.g. for interpolation. */
export interface Stringable {
    __str__: Callable<typeof NO_ARGS_SIG, string>;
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
    const method = value.__len__;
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
            obj[dunder] !== (Object.prototype as any)[dunder],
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
 * The signature of a reference's `__set__` (one lazy parameter which gets the
 * right-hand side {@link CSTNode})
 */
export const SET_SIG: Signature<["value"], never, [], never> = {
    byName: { value: { kind: "macro" } },
    head: ["value"],
    tail: [],
};

/**
 * A reference to an assignable slot, with a `__get__` and a `__set__` to read
 * and write it.
 *
 * Per-location semantics live in subclasses. `__get__` and `__set__` are
 * {@link Callable}s over {@link getValue} and {@link assign}; a subclass that
 * only stores values overrides {@link getValue} and {@link setValue}; a
 * subclass that wants control over the right-hand side's evaluation overrides
 * {@link assign} instead.
 */
export abstract class Ref {
    /** Default: dispatch directly to {@link getValue}. */
    readonly __get__ = new Builtin(
        (ctx: Context) => this.getValue(ctx),
        NO_ARGS_SIG,
    );
    /** Default: dispatch directly to {@link assign}. */
    readonly __set__ = new Builtin(
        (ctx: Context, form: unknown) => this.assign(ctx, form as CSTNode<any>),
        SET_SIG,
    );
    /**
     * Default: evaluate the form, store the value, and return it (assignment is
     * an expression). Override this in subclasses that need to skip evaluation
     * of values.
     */
    *assign(ctx: Context, form: CSTNode<any>): TaskGen<any> {
        const value = yield* ctx.task.eval(form, ctx, []);
        yield* this.setValue(ctx, value);
        return value;
    }
    /** Read this location's current value. */
    abstract getValue(ctx: Context): TaskGen<any>;
    /** Store an already-computed value in this location. */
    abstract setValue(ctx: Context, value: any): TaskGen<void>;

    /** True if this reference can supply a "this" context. */
    abstract readonly hasThis: boolean;
    /** The value of the reference's "this" context, if {@link hasThis} is true. */
    abstract readonly this_: unknown;

    /**
     * Ref is duck typed - anything with a `__get__` and `__set__` is considered
     * a Ref.
     */
    static [Symbol.hasInstance](
        x: unknown,
    ): x is { __get__: unknown; __set__: unknown } {
        return (
            typeof x === "object" &&
            x !== null &&
            Reflect.has(x, "__get__") &&
            Reflect.has(x, "__set__")
        );
    }
}

/** A reference to a variable: reads and writes go through the Env. */
export class NameRef extends Ref {
    hasThis = false;
    this_ = undefined;
    constructor(
        /**
         * The environment the name was looked up in (Env finds the scope that
         * defines it).
         */
        readonly env: Env,
        readonly name: string,
    ) {
        super();
    }
    *getValue(ctx: Context): TaskGen<any> {
        const { 0: value, 1: exists } = this.env.get(this.name);
        if (!exists) {
            return yield* handleError(
                ctx,
                new BNameError("backolon.variable.nonexistent", [this.name]),
            );
        }
        return value;
    }
    *setValue(ctx: Context, value: any): TaskGen<void> {
        yield* this.env.set(this.name, value, ctx);
        if (value?.__set_name__) {
            yield* callValue(ctx, value.__set_name__, value, [this.name], true);
        }
        if (value instanceof NativelyCallable) {
            value.name ??= this.name;
        }
    }
}

/**
 * A reference to `container[key]`: the container and key are evaluated once,
 * when the ref is built.
 */
export class IndexRef extends Ref {
    hasThis = true;
    constructor(
        readonly container: any,
        readonly key: any,
    ) {
        super();
    }
    *getValue(): TaskGen<any> {
        return this.container[this.key];
    }
    *setValue(ctx: Context, value: any): TaskGen<void> {
        this.container[this.key] = value;
    }
    get this_() {
        return this.container;
    }
}

/**
 * The wrapper a location-producing form evaluates to: evaluation reads it (its
 * unwrap is the reference's `__get__`), while a caller that whitelists wrappers
 * -- the assignment machinery -- receives it whole and resolves it back to the
 * reference inside.
 */
export class RefWrapper extends Wrapper {
    constructor(readonly ref: Ref) {
        super();
    }
    protected *unwrap(ctx: Context): TaskGen<any> {
        return yield* callValue(ctx, this.ref.__get__, this.ref, []);
    }
}

/**
 * Used by {@link None}. Every argument, positional and keyword, is lazy so a
 * call on a short-circuited chain evaluates nothing.
 */
const LAZY_ARGUMENTS_SIG: Signature<[], "arguments", [], "kwargs"> = {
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
 * through it -- reads, writes, calls -- must quietly do nothing instead of
 * crashing.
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
    hasThis = false;
    this_ = undefined;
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
    *getValue(): TaskGen<any> {
        return this.value;
    }
    /** A computed write (compound assignment, destructuring) is discarded. */
    *setValue(): TaskGen<void> {}
    override *assign(): TaskGen<any> {
        return this;
    }
    /** Calls are discarded as well: everything lazy, returns the None. */
    readonly __call__ = new Builtin(() => this, LAZY_ARGUMENTS_SIG);
}

/**
 * The wrapper a dot expression produces around a {@link None}, as it produces a
 * {@link RefWrapper} around any other reference: evaluation reads it (its
 * unwrap is the None's `__get__`, so a plain read of the chain yields the
 * wrapped null or undefined), while the assignment machinery resolves it back
 * to the None inside.
 */
export class NoneWrapper extends RefWrapper {
    constructor(none: None) {
        super(none);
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

import { LinkedList } from "@r47onfire/game-math";
import type { CSTNode } from "@r47onfire/nebula";
import { BNameError, BTypeError } from "../errors";
import { StackTreeNode } from "../errors/compress";
import { callValue, type Env, type Task, type TaskGen } from "../runtime";
import { handleError, TryCatchHandler } from "../runtime/trycatch";
import {
    Builtin,
    NativelyCallable,
    NO_ARGS_SIG,
    ONE_ARG_SIG,
    Signature,
    SIGNATURE,
} from "./builtin_function";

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

/**
 * A value that wraps another value: produces the wrapped value from
 * {@link __unwrap__}. {@link Task.eval} unwraps every value it returns, unless
 * the wrapper is an instance of a wrapper class the caller is prepared to
 * receive.
 */
export abstract class Wrapper {
    /**
     * Produce the wrapped value.
     *
     * The default value is a {@link Builtin} that simply calls {@link unwrap}; a
     * subclass may replace it with another {@link Callable} after `super()`.
     */
    readonly __unwrap__ = new Builtin(
        (task, env, traceback, handlers) =>
            this.unwrap(task, env, traceback, handlers),
        NO_ARGS_SIG,
    );
    constructor() {}
    protected abstract unwrap(
        task: Task,
        env: Env,
        traceback: LinkedList<StackTreeNode>,
        handlers: LinkedList<TryCatchHandler>,
    ): TaskGen<any>;
}

/**
 * Whether a value is a wrapper: it carries both a **tag** property and an
 * **unwrap**. The tag is a plain property, never computed, so probing a value
 * for wrapper-ness does not run code.
 */
export const isWrapper = (x: unknown): x is Wrapper =>
    x !== null &&
    (typeof x === "object" || typeof x === "function") &&
    "__unwrap__" in x;

/**
 * A form's run handler returns this to say "my value is this other form's
 * value" -- a parenthesized form's inner form, a sequence block's last form, a
 * let's bindings. {@link Task.eval} handles it specially and evaluates the
 * wrapped form on the spot, with the whitelist the original caller passed, so a
 * wrapper the inner form produces reaches that caller instead of being
 * unexpectedly unwrapped on the way through.
 *
 * {@link TailCall.__unwrap__} is the same evaluation with no whitelist, for any
 * path that unwraps it outside of eval's inline handling.
 */
export class TailCall extends Wrapper {
    constructor(
        /** The form to evaluate in the returning form's place. */
        readonly form: CSTNode<any>,
        /** The environment to evaluate it in (a forwarder may cross scopes). */
        readonly env: Env,
    ) {
        super();
    }
    protected *unwrap(
        task: Task,
        _env: Env,
        traceback: LinkedList<StackTreeNode>,
        handlers: LinkedList<TryCatchHandler>,
    ): TaskGen<any> {
        return yield* task.eval(this.form, this.env, traceback, handlers, []);
    }
}

export interface NoncommutativeMathable {
    __add__: Callable<typeof ONE_ARG_SIG, any>;
    __sub__: Callable<typeof ONE_ARG_SIG, any>;
    __mul__: Callable<typeof ONE_ARG_SIG, any>;
    __div__: Callable<typeof ONE_ARG_SIG, any>;
    __matmul__?: Callable<typeof ONE_ARG_SIG, any>;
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
}

export interface Comparable {
    __lt__?: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
    __gt__?: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
    __le__?: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
    __ge__?: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
    __eq__?: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
    __ne__?: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
}

export function* bool(
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    value: any,
): TaskGen<boolean> {
    while (typeof value !== "boolean") {
        value = yield* callValue(
            task,
            env,
            traceback,
            handlers,
            value.__bool__,
            value,
            [],
            true,
        );
    }
    return value;
}

/**
 * Runs a binary method handler on the two left and right objects, by first
 * trying `left.__op__(right)` and then `right.__rop__(left)` and throwing if
 * neither exists or returns a valid value.
 */
export function* runBinaryMethod(
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    op: string,
    left: any,
    right: any,
) {
    const method = `__${op}__`;
    const reflectedMethod = `__r${op}__`;

    let result = left?.[method]
        ? yield* callValue(
              task,
              env,
              traceback,
              handlers,
              left[method],
              left,
              [right],
              true,
          )
        : NotImplemented;
    if (result !== NotImplemented) return result;
    result = right?.[reflectedMethod]
        ? yield* callValue(
              task,
              env,
              traceback,
              handlers,
              right[reflectedMethod],
              right,
              [left],
              true,
          )
        : NotImplemented;
    if (result !== NotImplemented) return result;
    return yield* handleError(
        task,
        env,
        traceback,
        handlers,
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
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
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
        const result = yield* callValue(
            task,
            env,
            traceback,
            handlers,
            method,
            obj,
            [arg],
            true,
        );
        if (result !== NotImplemented) return result as boolean;
    }
    if (op === "eq") return left === right;
    if (op === "ne") return left !== right;
    if (!hasOrderingMethod(left) && !hasOrderingMethod(right)) {
        return yield* handleError(
            task,
            env,
            traceback,
            handlers,
            new BTypeError("backolon.operator.compare.unorderable", [
                left,
                right,
            ]),
        );
    }
    return yield* handleError(
        task,
        env,
        traceback,
        handlers,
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
    byName: { value: { kind: "lazy" } },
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
        (
            task: Task,
            env: Env,
            traceback: LinkedList<StackTreeNode>,
            handlers: LinkedList<TryCatchHandler>,
        ) => this.getValue(task, env, traceback, handlers),
        NO_ARGS_SIG,
    );
    /** Default: dispatch directly to {@link assign}. */
    readonly __set__ = new Builtin(
        (
            task: Task,
            env: Env,
            traceback: LinkedList<StackTreeNode>,
            handlers: LinkedList<TryCatchHandler>,
            form: unknown,
        ) => this.assign(task, env, traceback, handlers, form as CSTNode<any>),
        SET_SIG,
    );
    /**
     * Default: evaluate the form, store the value, and return it (assignment is
     * an expression). Override this in subclasses that need to skip evaluation
     * of values.
     */
    *assign(
        task: Task,
        env: Env,
        traceback: LinkedList<StackTreeNode>,
        handlers: LinkedList<TryCatchHandler>,
        form: CSTNode<any>,
    ): TaskGen<any> {
        const value = yield* task.eval(form, env, traceback, handlers, []);
        yield* this.setValue(task, env, traceback, handlers, value);
        return value;
    }
    /** Read this location's current value. */
    abstract getValue(
        task: Task,
        env: Env,
        traceback: LinkedList<StackTreeNode>,
        handlers: LinkedList<TryCatchHandler>,
    ): TaskGen<any>;
    /** Store an already-computed value in this location. */
    abstract setValue(
        task: Task,
        env: Env,
        traceback: LinkedList<StackTreeNode>,
        handlers: LinkedList<TryCatchHandler>,
        value: any,
    ): TaskGen<void>;

    /**
     * Ref is duck typed - anything with a `__get__` and `__set__` is considered
     * a Ref.
     */
    static [Symbol.hasInstance](x: unknown): x is Ref {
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
    *getValue(
        task: Task,
        env: Env,
        traceback: LinkedList<StackTreeNode>,
        handlers: LinkedList<TryCatchHandler>,
    ): TaskGen<any> {
        const { 0: value, 1: exists } = this.env.get(this.name);
        if (!exists) {
            return yield* handleError(
                task,
                env,
                traceback,
                handlers,
                new BNameError("backolon.variable.nonexistent", [this.name]),
            );
        }
        return value;
    }
    *setValue(
        task: Task,
        _env: Env,
        traceback: LinkedList<StackTreeNode>,
        handlers: LinkedList<TryCatchHandler>,
        value: any,
    ): TaskGen<void> {
        yield* this.env.set(this.name, value, task, traceback, handlers);
    }
}

/**
 * A reference to `container[key]`: the container and key are evaluated once,
 * when the ref is built.
 */
export class IndexRef extends Ref {
    constructor(
        readonly container: any,
        readonly key: any,
    ) {
        super();
    }
    *getValue(): TaskGen<any> {
        return this.container[this.key];
    }
    *setValue(
        _task: Task,
        _env: Env,
        _traceback: LinkedList<StackTreeNode>,
        _handlers: LinkedList<TryCatchHandler>,
        value: any,
    ): TaskGen<void> {
        this.container[this.key] = value;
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
    protected *unwrap(
        task: Task,
        env: Env,
        traceback: LinkedList<StackTreeNode>,
        handlers: LinkedList<TryCatchHandler>,
    ): TaskGen<any> {
        return yield* callValue(
            task,
            env,
            traceback,
            handlers,
            this.ref.__get__,
            this.ref,
            [],
        );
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
        arguments: { kind: "lazy" },
        kwargs: { kind: "lazy" },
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
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    targetNode: CSTNode<any>,
): TaskGen<Ref> {
    let resolved = yield* task.eval(targetNode, env, traceback, handlers, [
        Wrapper,
    ]);
    for (;;) {
        if (resolved instanceof RefWrapper) resolved = resolved.ref;
        if (resolved instanceof Ref) return resolved;
        resolved = yield* handleError(
            task,
            env,
            traceback,
            handlers,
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
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    targetNode: CSTNode<any>,
    valueNode: CSTNode<any>,
): TaskGen<any> {
    const ref = yield* nodeToRef(task, env, traceback, handlers, targetNode);
    return yield* callValue(
        task,
        env,
        traceback,
        handlers,
        ref.__set__,
        ref,
        [valueNode],
        false,
    );
}

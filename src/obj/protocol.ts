import { LinkedList } from "@r47onfire/game-math";
import type { CSTNode } from "@r47onfire/nebula";
import { BNameError, BTypeError } from "../errors";
import { StackTreeNode } from "../errors/compress";
import { callValue, type Env, type Task, type TaskGen } from "../runtime";
import { handleError, TryCatchHandler } from "../runtime/trycatch";
import {
    Builtin,
    NO_ARGS_SIG,
    ONE_ARG_SIG,
    Signature,
} from "./builtin_function";

export const NotImplemented = Symbol("NotImplemented");

/** A class of wrappers, as threaded through the evaluation context. */
export type WrapperClass = abstract new (...args: any[]) => Wrapper;

/**
 * A duck-typed callable: its `__call__` is another Callable, and its
 * `__signature__` says how a call to it is bound. Layers wrap layers until a
 * {@link Builtin} bottoms the chain out.
 */
export interface CallableObject<P extends Signature, R = unknown> {
    __call__: Callable<P, R>;
    __signature__: Callable<Signature<[], never, [], never>, P>;
}

/**
 * Anything that can be called through callValue: either a duck-typed object
 * whose `__call__` is another Callable, or a {@link Builtin} wrapping a real
 * function. A raw function is not itself a Callable -- it joins the protocol
 * through its `__call__` property, a getter on Function.prototype that
 * manufactures a Builtin for it.
 */
export type Callable<P extends Signature<any> = Signature<never>, R = unknown> =
    CallableObject<P, R> | Builtin<P, R>;

/**
 * A value that wraps another value: produces the wrapped value from
 * {@link __unwrap__}. {@link Task.eval} unwraps every value it returns, unless
 * the wrapper is an instance of a wrapper class the caller is prepared to
 * receive.
 */
export abstract class Wrapper {
    /**
     * Produce the wrapped value, as a Callable in its own right: a Builtin
     * around the subclass's unwrapValue, so it keeps its wrapper when extracted
     * and passed to callValue on its own. A subclass may replace it with
     * another Callable after super().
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
    throw new BTypeError("backolon.operator.binary.incompatible_types", [
        op,
        left,
        right,
    ]);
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
        throw new BTypeError("backolon.operator.compare.unorderable", [
            left,
            right,
        ]);
    }
    throw new BTypeError("backolon.operator.compare.wrong_type", [
        op,
        left,
        right,
    ]);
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
 * A reference to an assignable slot, with hooks to read and write it.
 *
 * Assignment has no grammar hook. Instead, forms that produce locations (a
 * name, an indexing) evaluate to a Ref, and {@link Task.eval}'s unwrap loop
 * reads it for any caller that did not whitelist wrappers -- so a Ref only
 * survives into the hands of the assignment machinery, which is the one caller
 * that whitelists {@link Wrapper} for its target.
 *
 * Per-location assignment semantics live in Ref subclasses. A subclass that
 * only stores values overrides {@link setValue}; a subclass that wants control
 * over the right-hand side's evaluation overrides {@link assign} as well.
 */
export abstract class Ref extends Wrapper {
    /**
     * Assign the right-hand side form to this location, as a Callable in its
     * own right: a Builtin around the subclass's assign, so it keeps its
     * behavior when extracted and passed to callValue on its own. A subclass
     * may replace it with another Callable after super().
     */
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
     * The default assignment: evaluate the form, store the value, and return it
     * (assignment is an expression). Overriding this -- not {@link Ref.setValue}
     * -- is how a location defers or skips the right-hand side's evaluation.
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
    /** Store an already-computed value in this location. */
    abstract setValue(
        task: Task,
        env: Env,
        traceback: LinkedList<StackTreeNode>,
        handlers: LinkedList<TryCatchHandler>,
        value: any,
    ): TaskGen<void>;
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
    protected *unwrap(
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
        env: Env,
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
    protected *unwrap(): TaskGen<any> {
        return this.container[this.key];
    }
    *setValue(
        task: Task,
        env: Env,
        traceback: LinkedList<StackTreeNode>,
        handlers: LinkedList<TryCatchHandler>,
        value: any,
    ): TaskGen<void> {
        this.container[this.key] = value;
    }
}

/** Read a wrapper's current value: call its `__unwrap__`. */
export function* readRef(
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    wrapper: Wrapper,
): TaskGen<any> {
    return yield* callValue(
        task,
        env,
        traceback,
        handlers,
        wrapper.__unwrap__,
        wrapper,
        [],
        true,
    );
}

/**
 * Evaluate a target form and return the reference it denotes: the form is
 * evaluated whitelisting every wrapper, and the result must be writable -- a
 * {@link Ref}, or any wrapper carrying a `__set__`. Anything else is not an
 * assignment target.
 */
export function* resolveTarget(
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    targetNode: CSTNode<any>,
): TaskGen<Wrapper> {
    let resolved = yield* task.eval(targetNode, env, traceback, handlers, [
        Wrapper,
    ]);
    for (;;) {
        if (isWrapper(resolved) && (resolved as any).__set__ !== undefined)
            return resolved;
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
 * Assign the right-hand side form to a target form: resolve the target, then
 * call its `__set__`.
 *
 * @returns The assigned value.
 */
export function* assignTarget(
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    targetNode: CSTNode<any>,
    valueNode: CSTNode<any>,
): TaskGen<any> {
    const target = yield* resolveTarget(
        task,
        env,
        traceback,
        handlers,
        targetNode,
    );
    return yield* callValue(
        task,
        env,
        traceback,
        handlers,
        (target as any).__set__,
        target,
        [valueNode],
        false,
    );
}

/**
 * Write an already-computed value into a resolved target, as compound
 * assignment and destructuring do: there is no form left to be lazy with, so a
 * host Ref is written through {@link Ref.setValue} directly, and a
 * script-defined `__set__` is called with the value (which requires its
 * parameter to be a normal one -- a lazy `__set__` raises
 * `backolon.call.lazy_computed`, by the usual computed-call rule).
 */
export function* setTargetValue(
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    target: Wrapper,
    value: any,
): TaskGen<void> {
    if (target instanceof Ref) {
        yield* target.setValue(task, env, traceback, handlers, value);
        return;
    }
    yield* callValue(
        task,
        env,
        traceback,
        handlers,
        (target as any).__set__,
        target,
        [value],
        true,
    );
}

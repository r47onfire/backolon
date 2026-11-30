import { isArray } from "lib0/array";
import { abs, max } from "lib0/math";
import { BValueError, DivideByZeroError } from "../errors/classes";
import { callValue } from "../runtime/call";
import { handleError } from "../runtime/trycatch";
import {
    ARGUMENTS_SIG,
    Builtin,
    NO_ARGS_SIG,
    ONE_ARG_SIG,
} from "./builtin_function";
import {
    Absable,
    Callable,
    CallableObject,
    Comparable,
    ComparisonOp,
    Mathable,
    Negateable,
    NotImplemented,
    Sized,
    Stringable,
} from "./protocol";

declare global {
    interface Number extends Mathable, Negateable, Absable, Comparable {}
    interface BigInt extends Mathable, Negateable, Absable, Comparable {}
    /** Bool is treated as an int subclass */
    interface Boolean extends Number {}
    interface String extends Comparable, Sized {
        __add__: Callable<typeof ONE_ARG_SIG, string | typeof NotImplemented>;
        __mul__: Callable<typeof ONE_ARG_SIG, string | typeof NotImplemented>;
        __rmul__: Callable<typeof ONE_ARG_SIG, string | typeof NotImplemented>;
    }
    interface Array<T> extends Sized {
        __add__: Callable<typeof ONE_ARG_SIG, T[] | typeof NotImplemented>;
        __mul__: Callable<typeof ONE_ARG_SIG, T[] | typeof NotImplemented>;
        __rmul__: Callable<typeof ONE_ARG_SIG, T[] | typeof NotImplemented>;
        __eq__: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
        __ne__: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
    }
    interface Map<K, V> extends Sized {}
    interface Set<T> extends Sized {}

    // object implements only the default identity __eq__/__ne__
    // and the default __str__
    interface Object extends Comparable, Stringable {
        __bool__: Callable<typeof NO_ARGS_SIG, boolean>;
    }

    interface Function extends CallableObject<typeof ARGUMENTS_SIG, unknown> {}
}

Number.prototype.__add__ = new Builtin(function* (
    this: number,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "boolean") other = Number(other);
    if (typeof other === "bigint") {
        if (Number.isInteger(Number(this))) {
            return BigInt(this) + other;
        }
        return this + Number(other);
    }
    if (typeof other === "number") {
        return this + other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

// addition is commutative, conversions included
Number.prototype.__radd__ = Number.prototype.__add__;

Number.prototype.__sub__ = new Builtin(function* (
    this: number,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "boolean") other = Number(other);
    if (typeof other === "bigint") {
        if (Number.isInteger(Number(this))) {
            return BigInt(this) - other;
        }
        return this - Number(other);
    }
    if (typeof other === "number") {
        return this - other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

Number.prototype.__rsub__ = new Builtin(function* (
    this: number,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "boolean") other = Number(other);
    if (typeof other === "bigint") {
        if (Number.isInteger(Number(this))) {
            return other - BigInt(this);
        }
        return Number(other) - this;
    }
    if (typeof other === "number") {
        return other - this;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

Number.prototype.__mul__ = new Builtin(function* (
    this: number,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "boolean") other = Number(other);
    if (typeof other === "bigint") {
        if (Number.isInteger(Number(this))) {
            return BigInt(this) * other;
        }
        return this * Number(other);
    }
    if (typeof other === "number") {
        return this * other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

// multiplication is commutative, conversions included
Number.prototype.__rmul__ = Number.prototype.__mul__;

Number.prototype.__div__ = new Builtin(function* (
    this: number,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "boolean") other = Number(other);
    if (typeof other === "bigint") {
        if (Number.isInteger(Number(this))) {
            if (other === 0n) {
                return yield* handleError(
                    task,
                    env,
                    traceback,
                    handlers,
                    new DivideByZeroError("backolon.operator.divide_by_zero", [
                        this,
                    ]),
                );
            }
            return BigInt(this) / other;
        }
        return this / Number(other);
    }
    if (typeof other === "number") {
        return this / other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

Number.prototype.__rdiv__ = new Builtin(function* (
    this: number,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "boolean") other = Number(other);
    if (typeof other === "bigint") {
        if (Number.isInteger(Number(this))) {
            if (this === 0) {
                return yield* handleError(
                    task,
                    env,
                    traceback,
                    handlers,
                    new DivideByZeroError("backolon.operator.divide_by_zero", [
                        this,
                    ]),
                );
            }
            return other / BigInt(this);
        }
        return Number(other) / this;
    }
    if (typeof other === "number") {
        return other / this;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

Number.prototype.__neg__ = new Builtin(function* (
    this: number,
    task,
    env,
    traceback,
    handlers,
) {
    return -this;
}, NO_ARGS_SIG);

Number.prototype.__abs__ = new Builtin(function* (
    this: number,
    task,
    env,
    traceback,
    handlers,
) {
    return abs(this);
}, NO_ARGS_SIG);

// Ah, if only Javascript had preprocessor macros.

Number.prototype.__lt__ = new Builtin(function* (
    this: number,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    // booleans compare as 0/1: bool is an int subclass
    if (typeof other === "boolean") other = Number(other);
    if (typeof other === "number" || typeof other === "bigint") {
        return this < other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

Number.prototype.__gt__ = new Builtin(function* (
    this: number,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "boolean") other = Number(other);
    if (typeof other === "number" || typeof other === "bigint") {
        return this > other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

Number.prototype.__le__ = new Builtin(function* (
    this: number,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "boolean") other = Number(other);
    if (typeof other === "number" || typeof other === "bigint") {
        return this <= other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

Number.prototype.__ge__ = new Builtin(function* (
    this: number,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "boolean") other = Number(other);
    if (typeof other === "number" || typeof other === "bigint") {
        return this >= other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

Number.prototype.__eq__ = new Builtin(function* (
    this: number,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "boolean") other = Number(other);
    if (typeof other === "number") {
        return Number(this) === other;
    }
    if (typeof other === "bigint") {
        return Number.isInteger(Number(this)) && BigInt(this) === other;
    }
    return false;
}, ONE_ARG_SIG);

BigInt.prototype.__add__ = new Builtin(function* (
    this: bigint,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "bigint") {
        return this + other;
    }
    if (typeof other === "number") {
        if (Number.isInteger(other)) {
            return this + BigInt(other);
        }
        return Number(this) + other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

// addition is commutative, conversions included
BigInt.prototype.__radd__ = BigInt.prototype.__add__;

BigInt.prototype.__sub__ = new Builtin(function* (
    this: bigint,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "bigint") {
        return this - other;
    }
    if (typeof other === "number") {
        if (Number.isInteger(other)) {
            return this - BigInt(other);
        }
        return Number(this) - other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

BigInt.prototype.__rsub__ = new Builtin(function* (
    this: bigint,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "bigint") {
        return other - this;
    }
    if (typeof other === "number") {
        if (Number.isInteger(other)) {
            return BigInt(other) - this;
        }
        return other - Number(this);
    }
    return NotImplemented;
}, ONE_ARG_SIG);

BigInt.prototype.__mul__ = new Builtin(function* (
    this: bigint,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "bigint") {
        return this * other;
    }
    if (typeof other === "number") {
        if (Number.isInteger(other)) {
            return this * BigInt(other);
        }
        return Number(this) * other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

// multiplication is commutative, conversions included
BigInt.prototype.__rmul__ = BigInt.prototype.__mul__;

BigInt.prototype.__div__ = new Builtin(function* (
    this: bigint,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "bigint") {
        if (other === 0n) {
            return yield* handleError(
                task,
                env,
                traceback,
                handlers,
                new BValueError("backolon.operator.divide_by_zero", [this]),
            );
        }
        return this / other;
    }
    if (typeof other === "number") {
        if (Number.isInteger(other)) {
            if (other === 0) {
                return yield* handleError(
                    task,
                    env,
                    traceback,
                    handlers,
                    new BValueError("backolon.operator.divide_by_zero", [this]),
                );
            }
            return this / BigInt(other);
        }
        return Number(this) / other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

BigInt.prototype.__rdiv__ = new Builtin(function* (
    this: bigint,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "bigint") {
        if (this === 0n) {
            return yield* handleError(
                task,
                env,
                traceback,
                handlers,
                new BValueError("backolon.operator.divide_by_zero", [other]),
            );
        }
        return other / this;
    }
    if (typeof other === "number") {
        if (Number.isInteger(other)) {
            if (this === 0n) {
                return yield* handleError(
                    task,
                    env,
                    traceback,
                    handlers,
                    new BValueError("backolon.operator.divide_by_zero", [
                        other,
                    ]),
                );
            }
            return BigInt(other) / this;
        }
        return other / Number(this);
    }
    return NotImplemented;
}, ONE_ARG_SIG);

BigInt.prototype.__neg__ = new Builtin(function* (
    this: bigint,
    task,
    env,
    traceback,
    handlers,
) {
    return -this;
}, NO_ARGS_SIG);

BigInt.prototype.__abs__ = new Builtin(function* (
    this: bigint,
    task,
    env,
    traceback,
    handlers,
) {
    return this < 0n ? -this : this;
}, NO_ARGS_SIG);

BigInt.prototype.__lt__ = new Builtin(function* (
    this: bigint,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    // booleans compare as 0/1: bool is an int subclass
    if (typeof other === "boolean") other = Number(other);
    if (typeof other === "number" || typeof other === "bigint") {
        return this < other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

BigInt.prototype.__gt__ = new Builtin(function* (
    this: bigint,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "boolean") other = Number(other);
    if (typeof other === "number" || typeof other === "bigint") {
        return this > other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

BigInt.prototype.__le__ = new Builtin(function* (
    this: bigint,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "boolean") other = Number(other);
    if (typeof other === "number" || typeof other === "bigint") {
        return this <= other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

BigInt.prototype.__ge__ = new Builtin(function* (
    this: bigint,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "boolean") other = Number(other);
    if (typeof other === "number" || typeof other === "bigint") {
        return this >= other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

BigInt.prototype.__eq__ = new Builtin(function* (
    this: bigint,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "boolean") return this === BigInt(other);
    if (typeof other === "bigint") {
        return this === other;
    }
    if (typeof other === "number") {
        return Number.isInteger(other) && this === BigInt(other);
    }
    return false;
}, ONE_ARG_SIG);

// booleans are 0/1 in numeric contexts (bool is an int subclass), so
// every numeric method delegates to Number's with the value converted
Reflect.setPrototypeOf(Boolean.prototype, Number.prototype);

String.prototype.__add__ = new Builtin(function* (
    this: string,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "string") {
        return this + other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

// the repetition count for __mul__ on sequences: a nonnegative integer
// (a negative count repeats zero times), as a JS number
const repeatCount = (other: unknown): number | undefined => {
    if (typeof other === "number" && Number.isInteger(other)) {
        return max(0, other);
    }
    if (
        typeof other === "bigint" &&
        other >= 0n &&
        other <= BigInt(Number.MAX_SAFE_INTEGER)
    ) {
        return Number(other);
    }
    return undefined;
};

String.prototype.__mul__ = new Builtin(function* (
    this: string,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    const count = repeatCount(other);
    if (count !== undefined) {
        return this.repeat(count);
    }
    return NotImplemented;
}, ONE_ARG_SIG);

// the count is the other operand either way around
String.prototype.__rmul__ = String.prototype.__mul__;

String.prototype.__lt__ = new Builtin(function* (
    this: string,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "string") {
        return this < other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

String.prototype.__gt__ = new Builtin(function* (
    this: string,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "string") {
        return this > other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

String.prototype.__le__ = new Builtin(function* (
    this: string,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "string") {
        return this <= other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

String.prototype.__ge__ = new Builtin(function* (
    this: string,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (typeof other === "string") {
        return this >= other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

String.prototype.__eq__ = new Builtin(function* (
    this: string,
    task,
    env,
    traceback,
    handlers,
    other,
) {
    return typeof other === "string" && this === other;
}, ONE_ARG_SIG);

Array.prototype.__add__ = new Builtin(function* (
    this: unknown[],
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (isArray(other)) {
        return [...this, ...other];
    }
    return NotImplemented;
}, ONE_ARG_SIG);

Array.prototype.__mul__ = new Builtin(function* (
    this: unknown[],
    task,
    env,
    traceback,
    handlers,
    other,
) {
    const count = repeatCount(other);
    if (count !== undefined) {
        const out: unknown[] = [];
        for (let n = 0; n < count; n++) out.push(...this);
        return out;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

// the count is the other operand either way around
Array.prototype.__rmul__ = Array.prototype.__mul__;

Array.prototype.__eq__ = new Builtin(function* (
    this: unknown[],
    task,
    env,
    traceback,
    handlers,
    other,
) {
    if (!isArray(other) || other.length !== this.length) {
        return false;
    }
    for (let n = 0; n < this.length; n++) {
        const a = this[n] as Comparable;
        const b: unknown = other[n];
        const eq =
            a?.__eq__ !== undefined
                ? yield* callValue(
                      task,
                      env,
                      traceback,
                      handlers,
                      a.__eq__,
                      a,
                      [b],
                      true,
                  )
                : a === b;
        if (eq === NotImplemented) return NotImplemented;
        if (!eq) return false;
    }
    return true;
}, ONE_ARG_SIG);

Array.prototype.__len__ = String.prototype.__len__ = new Builtin(function* (
    this: unknown[] | string,
) {
    return this.length;
}, NO_ARGS_SIG);

Map.prototype.__len__ = Set.prototype.__len__ = new Builtin(function* (
    this: Map<unknown, unknown> | Set<unknown>,
) {
    return this.size;
}, NO_ARGS_SIG);

/**
 * Non-enumerable so it doesn't leak into every single for-in loop everywhere
 * and break everything
 */
const objectMethod = (method: string, f: Builtin<any>) =>
    Reflect.defineProperty(Object.prototype, method, {
        value: f,
        writable: true,
        configurable: true,
        enumerable: false,
    });
objectMethod(
    "__eq__",
    new Builtin(function* (
        this: unknown,
        task,
        env,
        traceback,
        handlers,
        other,
    ) {
        return this === other || NotImplemented;
    }, ONE_ARG_SIG),
);

// By default, if an object defined __eq__ but not __ne__ it ends up here.
objectMethod(
    "__ne__",
    new Builtin(function* (this: any, task, env, traceback, handlers, other) {
        const result = yield* callValue(
            task,
            env,
            traceback,
            handlers,
            this.__eq__,
            this,
            [other],
            true,
        );
        return result === NotImplemented ? result : !result;
    }, ONE_ARG_SIG),
);

objectMethod(
    "__bool__",
    new Builtin(function* (this: any, task, env, traceback, handlers) {
        const result: number | typeof NotImplemented = this.__len__
            ? yield* callValue(
                  task,
                  env,
                  traceback,
                  handlers,
                  this.__len__,
                  this,
                  [],
                  true,
              )
            : NotImplemented;
        if (result !== NotImplemented) return result > 0;
        return Boolean(this);
    }, ONE_ARG_SIG),
);

/**
 * Returns true if the objects are equal (negate=false) or unequal
 * (negate=true).
 */
const testEqual = function* (
    task: any,
    env: any,
    traceback: any,
    handlers: any,
    self: any,
    other: any,
    negate: boolean,
) {
    const method = negate ? self.__ne__ : self.__eq__;
    const result = yield* callValue(
        task,
        env,
        traceback,
        handlers,
        method,
        self,
        [other],
        true,
    );
    return result === NotImplemented ? (self === other) !== negate : result;
};

enum Finish {
    /** A false value settles it; a true one defers to **ne** */
    AND_NE,
    /** A true value settles it; a false one defers to **eq** */
    OR_EQ,
    /** No other method needs to be consulted to find the answer */
    ALL,
}
type Derivation = readonly [
    source: ComparisonOp,
    negate: boolean,
    finish: Finish,
];

/**
 * How each ordering method is derived from each of the others: [source dunder,
 * negate the source's answer, how the answer finishes]
 */
const derivations: Partial<Record<ComparisonOp, readonly Derivation[]>> = {
    lt: [
        ["le", false, Finish.AND_NE] as const,
        ["gt", true, Finish.AND_NE] as const,
        ["ge", true, Finish.ALL] as const,
    ],
    gt: [
        ["lt", true, Finish.AND_NE] as const,
        ["le", true, Finish.ALL] as const,
        ["ge", false, Finish.AND_NE] as const,
    ],
    le: [
        ["lt", false, Finish.OR_EQ] as const,
        ["gt", true, Finish.ALL] as const,
        ["ge", true, Finish.OR_EQ] as const,
    ],
    ge: [
        ["lt", true, Finish.ALL] as const,
        ["le", true, Finish.OR_EQ] as const,
        ["gt", false, Finish.OR_EQ] as const,
    ],
};

const deriveCompare = function* (
    task: any,
    env: any,
    traceback: any,
    handlers: any,
    self: any,
    other: any,
    op: ComparisonOp,
) {
    for (const { 0: source, 1: negate, 2: finish } of derivations[op]!) {
        const dunder = `__${source}__`;
        const method = self[dunder];
        if (
            method === undefined ||
            method === (Object.prototype as any)[dunder]
        ) {
            continue;
        }
        const result = yield* callValue(
            task,
            env,
            traceback,
            handlers,
            method,
            self,
            [other],
            true,
        );
        if (result === NotImplemented) continue;
        const value = negate ? !result : result;
        if (finish === Finish.ALL) return value;
        if (finish === Finish.AND_NE) {
            if (!value) return false;
            return yield* testEqual(
                task,
                env,
                traceback,
                handlers,
                self,
                other,
                true,
            );
        }
        if (value) return true;
        return yield* testEqual(
            task,
            env,
            traceback,
            handlers,
            self,
            other,
            false,
        );
    }
    return NotImplemented;
};

for (const method of ["lt", "gt", "le", "ge"] as ComparisonOp[]) {
    objectMethod(
        `__${method}__`,
        new Builtin(function* (
            this: any,
            task,
            env,
            traceback,
            handlers,
            other,
        ) {
            return yield* deriveCompare(
                task,
                env,
                traceback,
                handlers,
                this,
                other,
                method,
            );
        }, ONE_ARG_SIG),
    );
}

// The default string form of a value: the host's own conversion. Every
// value inherits it, so anything at all can be interpolated into a string;
// a type that wants a different form overrides it. Non-enumerable, like
// __eq__/__ne__ above.
objectMethod(
    "__str__",
    new Builtin(function* (this: unknown) {
        return String(this);
    }, NO_ARGS_SIG),
);

Function.prototype.__call__ = new Builtin(function* (
    this: Function,
    task,
    env,
    traceback,
    handlers,
    args,
) {
    task.vm.emit("call_js_function", [this, args]);
    return this(...args);
}, ARGUMENTS_SIG);

Function.prototype.__signature__ = new Builtin(
    () => ARGUMENTS_SIG,
    NO_ARGS_SIG,
);

import { isArray } from "lib0/array";
import { add, max } from "lib0/math";
import {
    AttributeError,
    BTypeError,
    DivideByZeroError,
    IndexError,
    KeyError,
    OverflowError,
    ValueError,
} from "../errors/classes";
import { chargeAllocation } from "../runtime/audit";
import { callValue } from "../runtime/call";
import type { Context } from "../runtime/context";
import { handleError } from "../runtime/trycatch";
import {
    Identifier,
    isSymbolBoring,
    prototypeDefaults,
    symbolRepr,
} from "../utils";
import {
    ARGUMENTS_SIG,
    Builtin,
    isJSClass,
    isNativeConstructor,
    isPlainJSFunction,
    NO_ARGS_SIG,
    ONE_ARG_SIG,
    TWO_ARGS_SIG,
} from "./builtin_function";
import { Ellipsis, NotImplemented } from "./no_truth_value";
import {
    Absable,
    Boring,
    Callable,
    CallableObject,
    Comparable,
    ComparisonOp,
    ConstructibleObject,
    Container,
    HasRepr,
    Invertable,
    Iterable,
    Mathable,
    Negateable,
    Sized,
    Stringable,
    Subscriptable,
} from "./protocol";
import { BoundRef, Ref } from "./ref";
import { delegateToRepr, joinReprs, reprOf } from "./repr";
import { RefWrapper } from "./wrapper";

declare global {
    interface Number
        extends
            Mathable,
            Negateable,
            Absable,
            Comparable,
            Invertable,
            Boring,
            HasRepr {}
    interface BigInt extends Number {}
    /** Bool is treated as an int subclass */
    interface Boolean extends Number {}
    interface String
        extends Comparable, Sized, Container, Stringable, Boring, HasRepr {
        __add__: Callable<typeof ONE_ARG_SIG, string | typeof NotImplemented>;
        __mul__: Callable<typeof ONE_ARG_SIG, string | typeof NotImplemented>;
        __rmul__: Callable<typeof ONE_ARG_SIG, string | typeof NotImplemented>;
    }
    interface Array<T> extends Sized, Container, Stringable, HasRepr {
        __add__: Callable<typeof ONE_ARG_SIG, T[] | typeof NotImplemented>;
        __mul__: Callable<typeof ONE_ARG_SIG, T[] | typeof NotImplemented>;
        __rmul__: Callable<typeof ONE_ARG_SIG, T[] | typeof NotImplemented>;
        __eq__: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
        __ne__: Callable<typeof ONE_ARG_SIG, boolean | typeof NotImplemented>;
    }
    interface Map<K, V>
        extends Sized, Container, Subscriptable, Stringable, HasRepr {
        __delitem__: Callable<typeof ONE_ARG_SIG, void>;
    }
    interface Set<T> extends Sized, Container, Stringable, HasRepr {}

    // object implements only the default identity __eq__/__ne__
    // and the default __str__
    interface Symbol extends Boring, HasRepr {}

    interface Object
        extends
            Comparable,
            Stringable,
            Subscriptable,
            Iterable,
            Boring,
            HasRepr {
        __bool__: Callable<typeof NO_ARGS_SIG, boolean>;
        __getattribute__: Callable<typeof ONE_ARG_SIG, any>;
        __getattr__: Callable<typeof ONE_ARG_SIG, any>;
        __setattr__: Callable<typeof TWO_ARGS_SIG, void>;
        __delattr__: Callable<typeof ONE_ARG_SIG, void>;
        __delitem__: Callable<typeof ONE_ARG_SIG, void>;
    }

    interface Function
        extends
            CallableObject<typeof ARGUMENTS_SIG, unknown>,
            ConstructibleObject<typeof ARGUMENTS_SIG, unknown> {}
}

/**
 * A numeric operation whose exact result is astronomically large (88**88**88)
 * makes JS throw a RangeError; that is a math error in the program, not a panic
 * in the runtime.
 */
const guardRange =
    (op: (a: any, b: any) => any) =>
    (a: any, b: any): any => {
        try {
            return op(a, b);
        } catch (e) {
            if (e instanceof RangeError)
                throw new OverflowError("backolon.operator.result_too_big");
            throw e;
        }
    };

const numberBinaryOp = (
    op: (a: any, b: any) => any,
    reflect = false,
    zeroCheck = false,
) => {
    op = guardRange(op);
    return new Builtin(function* (this: number, ctx, other) {
        if (typeof other === "boolean") other = Number(other);
        if (typeof other === "bigint") {
            if (Number.isInteger(Number(this))) {
                if (zeroCheck && (reflect ? this === 0 : other === 0n)) {
                    return yield* handleError(
                        ctx,
                        new DivideByZeroError(
                            "backolon.operator.divide_by_zero",
                            [this],
                        ),
                    );
                }
                const bigThis = BigInt(this);
                return reflect ? op(other, bigThis) : op(bigThis, other);
            }
            const numberOther = Number(other);
            return reflect ? op(numberOther, this) : op(this, numberOther);
        }
        if (typeof other === "number") {
            const a = reflect ? other : Number(this);
            const b = reflect ? Number(this) : other;
            const result = op(a, b);
            // An integer result too large for a double to represent
            // exactly is recomputed with bigints, to not lose precision
            if (
                Number.isInteger(a) &&
                Number.isInteger(b) &&
                Number.isInteger(result) &&
                !Number.isSafeInteger(result)
            )
                return op(BigInt(a), BigInt(b));
            return result;
        }
        return NotImplemented;
    }, ONE_ARG_SIG);
};

const numberUnaryOp = (op: (x: number | bigint) => number | bigint) =>
    new Builtin(function* (this: number) {
        return op(this);
    }, NO_ARGS_SIG);

Number.prototype.__add__ = numberBinaryOp(add);
// addition is commutative, conversions included
Number.prototype.__radd__ = Number.prototype.__add__;
Number.prototype.__sub__ = numberBinaryOp((a, b) => a - b);
Number.prototype.__rsub__ = numberBinaryOp((a, b) => a - b, true);
Number.prototype.__mul__ = numberBinaryOp((a, b) => a * b);
// multiplication is commutative, conversions included
Number.prototype.__rmul__ = Number.prototype.__mul__;
Number.prototype.__div__ = numberBinaryOp((a, b) => a / b, false, true);
Number.prototype.__rdiv__ = numberBinaryOp((a, b) => a / b, true, true);
Number.prototype.__mod__ = numberBinaryOp((a, b) => a % b, false, true);
Number.prototype.__rmod__ = numberBinaryOp((a, b) => a % b, true, true);
Number.prototype.__pow__ = numberBinaryOp((a, b) => a ** b);
Number.prototype.__rpow__ = numberBinaryOp((a, b) => a ** b, true);
Number.prototype.__and__ = numberBinaryOp((a, b) => a & b);
// bitwise and is commutative, conversions included
Number.prototype.__rand__ = Number.prototype.__and__;
Number.prototype.__or__ = numberBinaryOp((a, b) => a | b);
// bitwise or is commutative, conversions included
Number.prototype.__ror__ = Number.prototype.__or__;
Number.prototype.__xor__ = numberBinaryOp((a, b) => a ^ b);
// bitwise xor is commutative, conversions included
Number.prototype.__rxor__ = Number.prototype.__xor__;
Number.prototype.__shl__ = numberBinaryOp((a, b) => a << b);
Number.prototype.__rshl__ = numberBinaryOp((a, b) => a << b, true);
Number.prototype.__shr__ = numberBinaryOp((a, b) => a >> b);
Number.prototype.__rshr__ = numberBinaryOp((a, b) => a >> b, true);

Number.prototype.__neg__ = BigInt.prototype.__neg__ = numberUnaryOp((x) => -x);
Number.prototype.__abs__ = BigInt.prototype.__abs__ = numberUnaryOp((x) =>
    x >= 0 ? x : -x,
);
Number.prototype.__invert__ = BigInt.prototype.__invert__ = numberUnaryOp(
    (x) => ~x,
);

const numberCompareOp = (
    f: (left: number | bigint, right: number | bigint) => boolean,
) =>
    new Builtin(function* (this: number, ctx, other) {
        // booleans compare as 0/1: bool is an int subclass
        if (typeof other === "boolean") other = Number(other);
        if (typeof other === "number" || typeof other === "bigint") {
            return f(this, other);
        }
        return NotImplemented;
    }, ONE_ARG_SIG);

Number.prototype.__lt__ = BigInt.prototype.__lt__ = numberCompareOp(
    (a, b) => a < b,
);
Number.prototype.__gt__ = BigInt.prototype.__gt__ = numberCompareOp(
    (a, b) => a > b,
);
Number.prototype.__le__ = BigInt.prototype.__le__ = numberCompareOp(
    (a, b) => a <= b,
);
Number.prototype.__ge__ = BigInt.prototype.__ge__ = numberCompareOp(
    (a, b) => a >= b,
);

Number.prototype.__eq__ = new Builtin(function* (this: number, ctx, other) {
    if (typeof other === "boolean") other = Number(other);
    if (typeof other === "number") {
        return Number(this) === other;
    }
    if (typeof other === "bigint") {
        return Number.isInteger(Number(this)) && BigInt(this) === other;
    }
    return false;
}, ONE_ARG_SIG);

const bigIntBinaryOp = (
    op: (a: any, b: any) => any,
    reflect = false,
    zeroCheck = false,
) =>
    new Builtin(function* (this: bigint, ctx, other) {
        op = guardRange(op);
        if (typeof other === "boolean") other = Number(other);
        if (typeof other === "bigint") {
            if (zeroCheck && (reflect ? this === 0n : other === 0n)) {
                return yield* handleError(
                    ctx,
                    new ValueError("backolon.operator.divide_by_zero", [
                        reflect ? other : this,
                    ]),
                );
            }
            return reflect ? op(other, this) : op(this, other);
        }
        if (typeof other === "number") {
            if (Number.isInteger(other)) {
                if (zeroCheck && (reflect ? this === 0n : other === 0)) {
                    return yield* handleError(
                        ctx,
                        new ValueError("backolon.operator.divide_by_zero", [
                            reflect ? other : this,
                        ]),
                    );
                }
                const bigOther = BigInt(other);
                return reflect ? op(bigOther, this) : op(this, bigOther);
            }
            return reflect ? op(other, Number(this)) : op(Number(this), other);
        }
        return NotImplemented;
    }, ONE_ARG_SIG);

BigInt.prototype.__add__ = bigIntBinaryOp((a, b) => a + b);
// addition is commutative, conversions included
BigInt.prototype.__radd__ = BigInt.prototype.__add__;
BigInt.prototype.__sub__ = bigIntBinaryOp((a, b) => a - b);
BigInt.prototype.__rsub__ = bigIntBinaryOp((a, b) => a - b, true);
BigInt.prototype.__mul__ = bigIntBinaryOp((a, b) => a * b);
// multiplication is commutative, conversions included
BigInt.prototype.__rmul__ = BigInt.prototype.__mul__;
BigInt.prototype.__div__ = bigIntBinaryOp((a, b) => a / b, false, true);
BigInt.prototype.__rdiv__ = bigIntBinaryOp((a, b) => a / b, true, true);
BigInt.prototype.__mod__ = bigIntBinaryOp((a, b) => a % b, false, true);
BigInt.prototype.__rmod__ = bigIntBinaryOp((a, b) => a % b, true, true);
BigInt.prototype.__pow__ = bigIntBinaryOp((a, b) => a ** b);
BigInt.prototype.__rpow__ = bigIntBinaryOp((a, b) => a ** b, true);
BigInt.prototype.__and__ = bigIntBinaryOp((a, b) => a & b);
// bitwise and is commutative, conversions included
BigInt.prototype.__rand__ = BigInt.prototype.__and__;
BigInt.prototype.__or__ = bigIntBinaryOp((a, b) => a | b);
// bitwise or is commutative, conversions included
BigInt.prototype.__ror__ = BigInt.prototype.__or__;
BigInt.prototype.__xor__ = bigIntBinaryOp((a, b) => a ^ b);
// bitwise xor is commutative, conversions included
BigInt.prototype.__rxor__ = BigInt.prototype.__xor__;
BigInt.prototype.__shl__ = bigIntBinaryOp((a, b) => a << b);
BigInt.prototype.__rshl__ = bigIntBinaryOp((a, b) => a << b, true);
BigInt.prototype.__shr__ = bigIntBinaryOp((a, b) => a >> b);
BigInt.prototype.__rshr__ = bigIntBinaryOp((a, b) => a >> b, true);

BigInt.prototype.__eq__ = new Builtin(function* (this: bigint, ctx, other) {
    if (typeof other === "boolean") return this === BigInt(other);
    if (typeof other === "bigint") {
        return this === other;
    }
    if (typeof other === "number") {
        return Number.isInteger(other) && this === BigInt(other);
    }
    return false;
}, ONE_ARG_SIG);

Reflect.setPrototypeOf(BigInt.prototype, Number.prototype);

// booleans are 0/1 in numeric contexts (bool is an int subclass), so
// every numeric method delegates to Number's with the value converted
Reflect.setPrototypeOf(Boolean.prototype, Number.prototype);

const MAX_STRING_RESULT = 2 ** 27;
const MAX_ARRAY_RESULT = 2 ** 24;
const repeatTooBig = (max: number, length: number, count: number): boolean =>
    length > 0 && count > max / length;

String.prototype.__add__ = new Builtin(function* (this: string, ctx, other) {
    if (typeof other === "string") {
        // capped like repetition below: doubling a string in a loop
        // otherwise allocates exponentially between loop_check audits
        // and dies as a host RangeError ("Out of memory") panic
        if (this.length + other.length > MAX_STRING_RESULT)
            return yield* handleError(
                ctx,
                new OverflowError("backolon.operator.result_too_big"),
            );
        chargeAllocation(ctx, this.length + other.length);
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

String.prototype.__mul__ = new Builtin(function* (this: string, ctx, other) {
    const count = repeatCount(other);
    if (count !== undefined) {
        if (repeatTooBig(MAX_STRING_RESULT, this.length, count))
            return yield* handleError(
                ctx,
                new OverflowError("backolon.operator.result_too_big"),
            );
        chargeAllocation(ctx, this.length * count);
        return this.repeat(count);
    }
    return NotImplemented;
}, ONE_ARG_SIG);

// the count is the other operand either way around
String.prototype.__rmul__ = String.prototype.__mul__;

String.prototype.__lt__ = new Builtin(function* (this: string, ctx, other) {
    if (typeof other === "string") {
        return this < other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

String.prototype.__gt__ = new Builtin(function* (this: string, ctx, other) {
    if (typeof other === "string") {
        return this > other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

String.prototype.__le__ = new Builtin(function* (this: string, ctx, other) {
    if (typeof other === "string") {
        return this <= other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

String.prototype.__ge__ = new Builtin(function* (this: string, ctx, other) {
    if (typeof other === "string") {
        return this >= other;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

String.prototype.__eq__ = new Builtin(function* (this: string, ctx, other) {
    return typeof other === "string" && this === other;
}, ONE_ARG_SIG);

String.prototype.__contains__ = new Builtin(function* (
    this: string,
    ctx,
    other,
) {
    return typeof other === "string" ? this.includes(other) : NotImplemented;
}, ONE_ARG_SIG);

Array.prototype.__add__ = new Builtin(function* (this: unknown[], ctx, other) {
    if (isArray(other)) {
        if (this.length + other.length > MAX_ARRAY_RESULT)
            return yield* handleError(
                ctx,
                new OverflowError("backolon.operator.result_too_big"),
            );
        chargeAllocation(ctx, (this.length + other.length) * 8);
        return [...this, ...other];
    }
    return NotImplemented;
}, ONE_ARG_SIG);

Array.prototype.__mul__ = new Builtin(function* (this: unknown[], ctx, other) {
    const count = repeatCount(other);
    if (count !== undefined) {
        if (repeatTooBig(MAX_ARRAY_RESULT, this.length, count))
            return yield* handleError(
                ctx,
                new OverflowError("backolon.operator.result_too_big"),
            );
        chargeAllocation(ctx, this.length * count * 8);
        const out: unknown[] = [];
        for (let n = 0; n < count; n++) out.push(...this);
        return out;
    }
    return NotImplemented;
}, ONE_ARG_SIG);

// the count is the other operand either way around
Array.prototype.__rmul__ = Array.prototype.__mul__;

Array.prototype.__eq__ = new Builtin(function* (this: unknown[], ctx, other) {
    if (!isArray(other) || other.length !== this.length) {
        return false;
    }
    for (let n = 0; n < this.length; n++) {
        const a = this[n] as Comparable;
        const b: unknown = other[n];
        const eq =
            a?.__eq__ !== undefined
                ? yield* callValue(ctx, a.__eq__, a, [b], true)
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

Array.prototype.__contains__ = new Builtin(function* (
    this: unknown[],
    _ctx,
    what,
) {
    return this.includes(what);
}, ONE_ARG_SIG);

Map.prototype.__contains__ = Set.prototype.__contains__ = new Builtin(
    function* (this: Map<unknown, unknown> | Set<unknown>, _ctx, what) {
        return this.has(what);
    },
    ONE_ARG_SIG,
);

// A Map's items are its entries; its attributes (reached with dot access,
// through the default __getattribute__) stay its own properties and methods.
Map.prototype.__getitem__ = new Builtin(function* (
    this: Map<unknown, unknown>,
    ctx,
    key,
) {
    if (!this.has(key))
        return yield* handleError(
            ctx,
            new KeyError("backolon.eval.no_key", [this, key]),
        );
    return this.get(key);
}, ONE_ARG_SIG);

Map.prototype.__setitem__ = new Builtin(function* (
    this: Map<unknown, unknown>,
    _ctx,
    key,
    value,
) {
    this.set(key, value);
}, TWO_ARGS_SIG);

Map.prototype.__delitem__ = new Builtin(function* (
    this: Map<unknown, unknown>,
    _ctx,
    key,
) {
    this.delete(key);
}, ONE_ARG_SIG);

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
    new Builtin(function* (this: unknown, ctx, other) {
        return this === other || NotImplemented;
    }, ONE_ARG_SIG),
);

// By default, if an object defined __eq__ but not __ne__ it ends up here.
objectMethod(
    "__ne__",
    new Builtin(function* (this: any, ctx, other) {
        const result = yield* callValue(ctx, this.__eq__, this, [other], true);
        return result === NotImplemented ? result : !result;
    }, ONE_ARG_SIG),
);

objectMethod(
    "__bool__",
    new Builtin(function* (this: any, ctx) {
        const result: number | typeof NotImplemented = this.__len__
            ? yield* callValue(ctx, this.__len__, this, [], true)
            : NotImplemented;
        if (result !== NotImplemented) return (result as number) > 0;
        return Boolean(this);
    }, NO_ARGS_SIG),
);

/** An iterator over a Javascript iterable, in __next__/Ellipsis shape. */
class JSIterator {
    constructor(private readonly iterator: Iterator<any>) {}
    declare __iter__: Builtin<typeof NO_ARGS_SIG, JSIterator>;
    declare __next__: Builtin<typeof NO_ARGS_SIG, any>;
    static {
        prototypeDefaults(this, {
            __iter__: new Builtin(function* (this: JSIterator) {
                return this;
            }, NO_ARGS_SIG),
            __next__: new Builtin(function* (this: JSIterator) {
                const step = this.iterator.next();
                return step.done ? Ellipsis : step.value;
            }, NO_ARGS_SIG),
        });
    }
}

// The default __iter__: adapt anything Javascript-iterable (lists, strings,
// Sets, Maps -- whose entries are [key, value] pairs) to the Backolon
// protocol.
objectMethod(
    "__iter__",
    new Builtin(function* (this: any, ctx) {
        const method = this && Object(this)[Symbol.iterator];
        if (typeof method !== "function")
            return yield* handleError(
                ctx,
                new BTypeError("backolon.eval.not_iterable", [this]),
            );
        return new JSIterator(method.call(this));
    }, NO_ARGS_SIG),
);

objectMethod(
    "__contains__",
    new Builtin(function* (this: any, ctx, item: any) {
        return this && Reflect.has(Object(this), item);
    }, ONE_ARG_SIG),
);

/**
 * The IndexError for an out-of-range integer index into a list or string, or
 * undefined if this access is not one.
 */
const indexError = (obj: any, key: any) => {
    const index =
        typeof key === "number"
            ? key
            : typeof key === "string" && /^-?\d+$/.test(key)
              ? Number(key)
              : undefined;
    if (
        index !== undefined &&
        Number.isInteger(index) &&
        (isArray(obj) || typeof obj === "string") &&
        (index < 0 || index >= obj.length)
    )
        return new IndexError("backolon.eval.index_out_of_range", [obj, index]);
    return undefined;
};

// The default attribute access: plain Javascript semantics, with one
// Backolon twist. An existing property (own or inherited, data or
// accessor) is the attribute -- own properties shadow the prototype,
// prototype accessors run with the receiver -- and anything else is up
// to __getattr__, which by default does not exist. The twist: a
// Ref-valued attribute (a property, or any duck-typed Ref with
// __get__/__set__) is bound to the receiver and auto-unwrapped on
// read, and delegated to on write and delete instead of being
// shadowed or removed -- see BoundRef in ref.ts. Item access
// (x.(key)) stays raw through Reflect, so it is the way to reach the
// Ref object itself.
objectMethod(
    "__getattribute__",
    new Builtin(function* (this: any, ctx, name: any) {
        ctx.task.vm.emit("object_get_prop", [name, this]);
        const badIndex = indexError(this, name);
        if (badIndex) return yield* handleError(ctx, badIndex);
        // Reflect.* throws on primitives; box them (8 .8, "x".length)
        if (Reflect.has(Object(this), name)) {
            const result = Reflect.get(Object(this), name);
            if (result instanceof Ref)
                return new RefWrapper(new BoundRef(result, this), ctx);
            // Only bind plain functions (not a class, not a Backolon callable)
            return isPlainJSFunction(result) ? result.bind(this) : result;
        }
        const result = yield* callValue(
            ctx,
            this.__getattr__,
            this,
            [name],
            true,
        );
        return result instanceof Ref
            ? new RefWrapper(new BoundRef(result, this), ctx)
            : result;
    }, ONE_ARG_SIG),
);

objectMethod(
    "__getattr__",
    new Builtin(function* (this: any, ctx, name: any) {
        return yield* handleError(
            ctx,
            new AttributeError("backolon.eval.no_attribute", [this, name]),
        );
    }, ONE_ARG_SIG),
);

objectMethod(
    "__setattr__",
    new Builtin(function* (this: any, ctx, name: any, value: any) {
        ctx.task.vm.emit("object_set_prop", [name, this, value]);
        const own = Reflect.getOwnPropertyDescriptor(Object(this), name);
        if (own && "value" in own && own.value instanceof Ref) {
            yield* new BoundRef(own.value, this).set(ctx, value);
            return;
        }
        Reflect.set(Object(this), name, value);
    }, TWO_ARGS_SIG),
);

objectMethod(
    "__getitem__",
    new Builtin(function* (this: any, ctx, key: any) {
        ctx.task.vm.emit("object_get_prop", [key, this]);
        const badIndex = indexError(this, key);
        if (badIndex) return yield* handleError(ctx, badIndex);
        return Reflect.get(Object(this), key);
    }, ONE_ARG_SIG),
);

objectMethod(
    "__setitem__",
    new Builtin(function* (this: any, ctx, key: any, value: any) {
        ctx.task.vm.emit("object_set_prop", [key, this, value]);
        Reflect.set(Object(this), key, value);
    }, TWO_ARGS_SIG),
);

objectMethod(
    "__delattr__",
    new Builtin(function* (this: any, ctx, name: any) {
        ctx.task.vm.emit("object_del_prop", [name, this]);
        const own = Reflect.getOwnPropertyDescriptor(Object(this), name);
        if (own && "value" in own && own.value instanceof Ref) {
            yield* new BoundRef(own.value, this).del(ctx);
            return;
        }
        Reflect.deleteProperty(Object(this), name);
    }, ONE_ARG_SIG),
);

objectMethod(
    "__delitem__",
    new Builtin(function* (this: any, ctx, key: any) {
        ctx.task.vm.emit("object_del_prop", [key, this]);
        Reflect.deleteProperty(Object(this), key);
    }, ONE_ARG_SIG),
);

/**
 * Returns true if the objects are equal (negate=false) or unequal
 * (negate=true).
 */
const testEqual = function* (
    ctx: Context,
    self: any,
    other: any,
    negate: boolean,
) {
    const method = negate ? self.__ne__ : self.__eq__;
    const result = yield* callValue(ctx, method, self, [other], true);
    return result === NotImplemented ? (self === other) !== negate : result;
};

enum Finish {
    /** A false value settles it; a true one defers to `__ne__` */
    AND_NE,
    /** A true value settles it; a false one defers to `__eq__` */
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
    ctx: Context,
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
        const result = yield* callValue(ctx, method, self, [other], true);
        if (result === NotImplemented) continue;
        const value = negate ? !result : result;
        if (finish === Finish.ALL) return value;
        if (finish === Finish.AND_NE) {
            if (!value) return false;
            return yield* testEqual(ctx, self, other, true);
        }
        if (value) return true;
        return yield* testEqual(ctx, self, other, false);
    }
    return NotImplemented;
};

for (const method of ["lt", "gt", "le", "ge"] as ComparisonOp[]) {
    objectMethod(
        `__${method}__`,
        new Builtin(function* (this: any, ctx, other) {
            return yield* deriveCompare(ctx, this, other, method);
        }, ONE_ARG_SIG),
    );
}

// The default string form of a value: the host's own conversion. Every
// value inherits it, so anything at all can be interpolated into a string;
// a type that wants a different form overrides it. Non-enumerable, like
// __eq__/__ne__ above.
const defaultStr = new Builtin(function* (this: unknown) {
    return String(this);
}, NO_ARGS_SIG);
objectMethod("__str__", defaultStr);

Array.prototype.__repr__ = new Builtin(function* (this: unknown[], ctx) {
    chargeAllocation(ctx, this.length * 16);
    return (
        (yield* delegateToRepr(ctx, this)) ?? `[${yield* joinReprs(ctx, this)}]`
    );
}, NO_ARGS_SIG);

Map.prototype.__repr__ = new Builtin(function* (
    this: Map<unknown, unknown>,
    ctx,
) {
    const delegated = yield* delegateToRepr(ctx, this);
    if (delegated !== undefined) return delegated;
    chargeAllocation(ctx, this.size * 32);
    if (this.size === 0) return "%[:]";
    const parts: string[] = [];
    for (const [key, value] of this)
        parts.push(`${yield* reprOf(ctx, key)}: ${yield* reprOf(ctx, value)}`);
    return `%[${parts.join(", ")}]`;
}, NO_ARGS_SIG);

Set.prototype.__repr__ = new Builtin(function* (this: Set<unknown>, ctx) {
    chargeAllocation(ctx, this.size * 16);
    return (
        (yield* delegateToRepr(ctx, this)) ??
        `%[${yield* joinReprs(ctx, [...this])}]`
    );
}, NO_ARGS_SIG);

String.prototype.__repr__ = new Builtin(function* (this: string, ctx) {
    chargeAllocation(ctx, this.length);
    return JSON.stringify(String(this));
}, NO_ARGS_SIG);
String.prototype.__boring__ = true;

Number.prototype.__repr__ = new Builtin(function* (this: number) {
    return Object.is(Number(this), -0) ? "-0" : String(this);
}, NO_ARGS_SIG);
Number.prototype.__boring__ = true;

Boolean.prototype.__repr__ = BigInt.prototype.__repr__ = new Builtin(function* (
    this: boolean | bigint,
) {
    return String(this);
}, NO_ARGS_SIG);
Boolean.prototype.__boring__ = BigInt.prototype.__boring__ = true;

Symbol.prototype.__repr__ = new Builtin(function* (this: symbol) {
    return symbolRepr(this);
}, NO_ARGS_SIG);
// Interned symbols (:name, Symbol.for) are boring -- the same symbol
// everywhere, so no datum label is needed to tell occurrences apart.
// Uninterned ones (::name, Symbol()) are identity-bearing and tracked.
Symbol.prototype.__boring__ = new Builtin(function* (this: symbol) {
    return isSymbolBoring(this);
}, NO_ARGS_SIG);

// The default boringness: tracked. Non-enumerable, like __str__, so
// obj.__boring__ answers for everything instead of raising no_attribute.
Reflect.defineProperty(Object.prototype, "__boring__", {
    value: false,
    writable: true,
    configurable: true,
    enumerable: false,
});

// The generic __repr__: plain objects ([...] collections) list their
// entries, a value with its own __str__ uses that (the __str__ fallback),
// host values with their own toString use it, and anything else is
// <TypeName>, with functions and modules naming themselves. Non-enumerable,
// like __str__.
objectMethod(
    "__repr__",
    new Builtin(function* (this: any, ctx) {
        const delegated = yield* delegateToRepr(ctx, this);
        if (delegated !== undefined) return delegated;
        if (this === Ellipsis) return "Ellipsis";
        if (this === NotImplemented) return "NotImplemented";
        if (this.__str__ !== defaultStr)
            return yield* callValue(ctx, this.__str__, this, [], true);
        const proto = Reflect.getPrototypeOf(this);
        if (proto === Object.prototype || proto === null) {
            const entries = Object.entries(this);
            if (entries.length === 0) return "[:]";
            const parts: string[] = [];
            for (const [key, value] of entries) {
                const shownKey = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)
                    ? key
                    : JSON.stringify(key);
                parts.push(`${shownKey}: ${yield* reprOf(ctx, value)}`);
            }
            return `[${parts.join(", ")}]`;
        }
        if (
            typeof this.toString === "function" &&
            this.toString !== Object.prototype.toString &&
            this.toString !== Function.prototype.toString
        )
            return String(this);
        return `<${(this.constructor?.name as string | undefined) || "object"}>`;
    }, NO_ARGS_SIG),
);

Function.prototype.__call__ = new Builtin(function* (
    this: Function,
    ctx,
    args,
) {
    ctx.task.vm.emit("call_js_function", [this, args]);
    // Early "class is not a function" error, for Javascript classes and
    // for native constructors (URL, Map, ...).
    if (isJSClass(this) || isNativeConstructor(this))
        return yield* handleError(
            ctx,
            new BTypeError("backolon.class.not_callable", [
                this.name || "anonymous",
            ]),
        );
    try {
        return this(...args);
    } catch (e) {
        // Bound classes/constructors and Proxy hide from the checks above
        // (no source, no prototype), so convert the engine's own
        // constructor-without-new TypeError. The phrasings are JSC's
        // ("calling Map constructor without new is invalid", "Use `new
        // URL(...)` instead of `URL(...)`", "Cannot call a constructor
        // Promise without |new|"), V8's ("Constructor Map requires
        // 'new'", "Class constructor File cannot be invoked without
        // 'new'", "Failed to construct 'URL': Please use the 'new'
        // operator, this DOM object constructor cannot be called as a
        // function"), and SpiderMonkey's ("Map constructor requires
        // 'new'").
        if (
            e instanceof TypeError &&
            /class constructors? .*without|class constructors must be invoked with|calling \S+ constructor without new|cannot call a constructor \S+ without|constructor cannot be invoked without|constructor requires 'new'|use `new \S+\(\.\.\.\)` instead of|use the 'new' operator.*cannot be called as a function/i.test(
                e.message,
            )
        )
            return yield* handleError(
                ctx,
                new BTypeError("backolon.class.not_callable", [
                    this.name.replace(/^bound /, "") || "anonymous",
                ]),
            );
        throw e;
    }
}, ARGUMENTS_SIG);

Function.prototype.__new__ = new Builtin(function* (this: Function, ctx, args) {
    ctx.task.vm.emit("construct_js_function", [this, args]);
    try {
        return Reflect.construct(this as any, args);
    } catch (e) {
        // Arrows, methods, generators, bound non-constructors, abstract
        // interface objects ("Illegal constructor": AbortSignal,
        // HTMLElement, ...), etc.
        if (
            e instanceof TypeError &&
            /is not a constructor|requires the first argument be a constructor|illegal constructor/i.test(
                e.message,
            )
        )
            return yield* handleError(
                ctx,
                new BTypeError("backolon.call.not_constructible", [this]),
            );
        throw e;
    }
}, ARGUMENTS_SIG);

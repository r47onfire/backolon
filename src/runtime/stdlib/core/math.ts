import { isArray } from "lib0/array";
import { StackEntryKind } from "../../../errors";
import { BTypeError } from "../../../errors/classes";
import {
    Builtin,
    oneArg,
    restArgs,
    twoArgs,
} from "../../../obj/builtin_function";
import type { Context } from "../../context";
import { handleError } from "../../trycatch";
import type { BackolonVM } from "../../vm";
import { moduleHelper } from "../moduleHelper";

/**
 * The `core:math` module: the host's `Math` constants and functions, wrapped as
 * builtins. `Math.random` is deliberately not here; randomness lives in
 * `core:random`, where it can be seeded.
 *
 * Arguments must be numbers (a bigint is converted with `Number(...)`, so a
 * very large one loses precision, as it would anywhere else a double is
 * needed). Anything else is a TypeError rather than being coerced the way
 * JavaScript's `Math` coerces. Results follow JavaScript: out-of-domain inputs
 * give NaN or an infinity, they do not throw.
 */

/** `value` as a double, or undefined if it is not a number at all. */
export const forceToNumber = (value: unknown): number | undefined =>
    typeof value === "number"
        ? value
        : typeof value === "bigint"
          ? Number(value)
          : undefined;

/**
 * Raise the TypeError for a non-number argument to `name`. Resuming the error
 * supplies the call's result, as with the other builtins.
 */
const handleNaN = (
    ctx: Context,
    funName: string,
    argName: string,
    value: unknown,
) => {
    const entry = ctx.argForms?.get(argName);
    const span = (isArray(entry) ? entry[0] : entry)?.span;
    return handleError(
        span ? ctx.addTraceback(argName, span, StackEntryKind.PARAMETER) : ctx,
        new BTypeError("backolon.operator.unary.wrong_type", [funName, value]),
    );
};

/** Wrap a one-argument `Math` function as a builtin named `name`. */
const unary = (
    name: string,
    f: (x: number) => number | boolean,
    summary: string,
    returns = "the result",
    returnType = "number",
) =>
    new Builtin(
        function* (ctx: Context, x: unknown) {
            const n = forceToNumber(x);
            if (n === undefined) return yield* handleNaN(ctx, name, "x", x);
            return f(n);
        },
        oneArg("x"),
        `${summary}
.func ${name}(x)
..param {number} x - the number
..returns {${returnType}} ${returns}
..throws [[TypeError]] - x is not a number`,
    );

/** Wrap a two-argument `Math` function as a builtin named `name`. */
const binary = (
    name: string,
    f: (a: number, b: number) => number,
    aName: string,
    aDoc: string,
    bName: string,
    bDoc: string,
    summary: string,
    returns: string,
) =>
    new Builtin(
        function* (ctx: Context, a: unknown, b: unknown) {
            const na = forceToNumber(a);
            if (na === undefined) return yield* handleNaN(ctx, name, "a", a);
            const nb = forceToNumber(b);
            if (nb === undefined) return yield* handleNaN(ctx, name, "b", b);
            return f(na, nb);
        },
        twoArgs(aName, bName),
        `${summary}
.func ${name}(${aName}, ${bName})
..param {number} ${aName} - ${aDoc}
..param {number} ${bName} - ${bDoc}
..returns {number} ${returns}
..throws [[TypeError]] - an argument is not a number`,
    );

/** Wrap a variadic `Math` function (`max`, `min`, `hypot`) as a builtin. */
const variadic = (
    name: string,
    f: (...values: number[]) => number,
    summary: string,
    returns: string,
) =>
    new Builtin(
        function* (ctx: Context, values: unknown[]) {
            const numbers: number[] = [];
            for (const value of values) {
                const n = forceToNumber(value);
                if (n === undefined)
                    return yield* handleNaN(ctx, name, "values", value);
                numbers.push(n);
            }
            return f(...numbers);
        },
        restArgs("values"),
        `${summary}
.func ${name}(...values)
..param ...values - the numbers
..returns {number} ${returns}
..throws [[TypeError]] - a value is not a number`,
    );

const constants: Record<string, number> = {
    pi: Math.PI,
    tau: 2 * Math.PI,
    e: Math.E,
    ln2: Math.LN2,
    ln10: Math.LN10,
    log2e: Math.LOG2E,
    log10e: Math.LOG10E,
    sqrt1_2: Math.SQRT1_2,
    sqrt2: Math.SQRT2,
    inf: Infinity,
    nan: NaN,
};

const constantDocs: Record<string, string> = {
    pi: "The ratio of a circle's circumference to its diameter, about 3.14159.",
    tau: "Twice [[pi]]: the ratio of a circle's circumference to its radius, about 6.28318. One full turn, in radians.",
    e: "Euler's number, the base of the natural logarithm, about 2.71828.",
    ln2: "The natural logarithm of 2, about 0.69315.",
    ln10: "The natural logarithm of 10, about 2.30259.",
    log2e: "The base-2 logarithm of [[e]], about 1.44270.",
    log10e: "The base-10 logarithm of [[e]], about 0.43429.",
    sqrt1_2: "The square root of 1/2, about 0.70711.",
    sqrt2: "The square root of 2, about 1.41421.",
    inf: "Positive infinity. Greater than every finite number; negate it for negative infinity.",
    nan: "Not a number: the result of an indeterminate computation such as 0/0. It compares unequal to everything, including itself; test for it with [[is_nan]].",
};
for (const name of Object.keys(constantDocs))
    constantDocs[name] += "\n.value {number}";

const functions: Record<string, Builtin<any, any>> = {
    // abs: unary(
    //     "abs",
    //     Math.abs,
    //     "The absolute value of x.",
    //     "x if it is not negative, -x otherwise",
    // ),
    acos: unary(
        "acos",
        Math.acos,
        "The arccosine of x, in radians; NaN outside [-1, 1].",
        "an angle in [0, pi]",
    ),
    acosh: unary(
        "acosh",
        Math.acosh,
        "The inverse hyperbolic cosine of x; NaN for x below 1.",
    ),
    asin: unary(
        "asin",
        Math.asin,
        "The arcsine of x, in radians; NaN outside [-1, 1].",
        "an angle in [-pi/2, pi/2]",
    ),
    asinh: unary("asinh", Math.asinh, "The inverse hyperbolic sine of x."),
    atan: unary(
        "atan",
        Math.atan,
        "The arctangent of x, in radians.",
        "an angle in (-pi/2, pi/2)",
    ),
    atan2: binary(
        "atan2",
        Math.atan2,
        "y",
        "the y coordinate",
        "x",
        "the x coordinate",
        "The angle, in radians, of the point (x, y) from the positive x axis, using the signs of both coordinates to pick the quadrant.",
        "an angle in (-pi, pi]",
    ),
    atanh: unary(
        "atanh",
        Math.atanh,
        "The inverse hyperbolic tangent of x; NaN outside [-1, 1], an infinity at the endpoints.",
    ),
    cbrt: unary("cbrt", Math.cbrt, "The cube root of x."),
    ceil: unary(
        "ceil",
        Math.ceil,
        "x rounded up to the nearest integer.",
        "the smallest integer not below x",
    ),
    clz32: unary(
        "clz32",
        Math.clz32,
        "The number of leading zero bits in the 32-bit integer x converts to.",
        "a count in [0, 32]",
    ),
    cos: unary("cos", Math.cos, "The cosine of x, where x is in radians."),
    cosh: unary("cosh", Math.cosh, "The hyperbolic cosine of x."),
    exp: unary("exp", Math.exp, "[[e]] raised to the power x."),
    expm1: unary(
        "expm1",
        Math.expm1,
        "[[e]] raised to the power x, minus 1, computed accurately for x near 0.",
    ),
    floor: unary(
        "floor",
        Math.floor,
        "x rounded down to the nearest integer.",
        "the largest integer not above x",
    ),
    fround: unary(
        "fround",
        Math.fround,
        "x rounded to the nearest single-precision (32-bit) float.",
    ),
    hypot: variadic(
        "hypot",
        Math.hypot,
        "The square root of the sum of the squares of the values: the length of the vector they are the components of. With no values it is 0.",
        "the length, never negative",
    ),
    imul: binary(
        "imul",
        Math.imul,
        "a",
        "the first factor",
        "b",
        "the second factor",
        "The product of a and b as 32-bit integers, wrapping on overflow.",
        "the low 32 bits of a * b, as a signed integer",
    ),
    is_finite: unary(
        "is_finite",
        Number.isFinite,
        "Whether x is a finite number: neither an infinity nor [[nan]].",
        "true if x is finite",
        "boolean",
    ),
    is_inf: unary(
        "is_inf",
        (x) => !Number.isFinite(x),
        "Whether x is an infinity, positive or negative.",
        "true if x is [[inf]] or -inf",
        "boolean",
    ),
    is_nan: unary(
        "is_nan",
        Number.isNaN,
        "Whether x is [[nan]]. The only reliable test for it, since nan compares unequal to itself.",
        "true if x is nan",
        "boolean",
    ),
    log: unary(
        "log",
        Math.log,
        "The natural logarithm of x; -inf for 0, NaN for negative x.",
    ),
    log10: unary(
        "log10",
        Math.log10,
        "The base-10 logarithm of x; -inf for 0, NaN for negative x.",
    ),
    log1p: unary(
        "log1p",
        Math.log1p,
        "The natural logarithm of 1 + x, computed accurately for x near 0; -[[inf]] for x = -1, [[nan]] below that.",
    ),
    log2: unary(
        "log2",
        Math.log2,
        "The base-2 logarithm of x; -[[inf]] for 0, [[nan]] for negative x.",
    ),
    max: variadic(
        "max",
        Math.max,
        "The largest of the values. With no values it is -[[inf]]; if any value is [[nan]] the result is nan.",
        "the largest value",
    ),
    min: variadic(
        "min",
        Math.min,
        "The smallest of the values. With no values it is [[inf]]; if any value is [[nan]] the result is nan.",
        "the smallest value",
    ),
    pow: binary(
        "pow",
        Math.pow,
        "base",
        "the base",
        "exponent",
        "the exponent",
        "base raised to the power exponent, as with the ''**'' operator.",
        "base ** exponent",
    ),
    round: unary(
        "round",
        Math.round,
        "x rounded to the nearest integer, half up (towards positive infinity).",
        "the nearest integer to x",
    ),
    sign: unary(
        "sign",
        Math.sign,
        "The sign of x.",
        "-1, 0, 1, or [[nan]], matching x",
    ),
    sin: unary("sin", Math.sin, "The sine of x, where x is in radians."),
    sinh: unary("sinh", Math.sinh, "The hyperbolic sine of x."),
    sqrt: unary("sqrt", Math.sqrt, "The square root of x; NaN for negative x."),
    tan: unary("tan", Math.tan, "The tangent of x, where x is in radians."),
    tanh: unary("tanh", Math.tanh, "The hyperbolic tangent of x."),
    trunc: unary(
        "trunc",
        Math.trunc,
        "x with its fractional part removed, rounding towards zero.",
        "the integer part of x",
    ),
};

export const createMathModule = (vm: BackolonVM) =>
    moduleHelper(vm, "core:math", { ...constants, ...functions }, constantDocs);

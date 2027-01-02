import { isArray } from "lib0/array";
import { BTypeError, ValueError } from "../../../errors/classes";
import { Builtin, ONE_ARG_SIG } from "../../../obj/builtin_function";
import { Bytes } from "../../../obj/bytes";
import { bool, str } from "../../../obj/protocol";
import type { Context } from "../../context";
import { decimalValue, integerValue } from "../../builtins/grammar_handlers";
import { isClassValue } from "../../class";
import { iterateAll } from "../../iterate";
import { Module } from "../../modules/module";
import { handleError } from "../../trycatch";
import type { BackolonVM } from "../../vm";
import { moduleHelper } from "../moduleHelper";
import { objectEntries } from "../../../utils";

/**
 * The `core:types` module: naming a value's type, testing for a type, and
 * converting between types. This is the piece a foreign-language evaluator (a
 * Knight interpreter, say) needs and cannot write for itself: there is no
 * `typeof` in the language, `0.constructor` is the host `Function`, and
 * `core:oop`'s `isinstance` rightly refuses non-classes, so "is this a number?"
 * had no answer a script could compute.
 *
 * The type names are interned symbols -- `:number`, `:string`, and so on -- so
 * they compare with `==` and print as themselves. The predicates partition the
 * same way `typeof` does: `is_list(x)` is exactly `typeof(x) == :list`, so a
 * list is not also an object here, and a bigint is not a number (it is an
 * integer, as is an integral number). `callable` in the builtins remains the
 * test for "can be called at all", classes and duck-typed `__call__` objects
 * included.
 *
 * The conversions are strict where Javascript's are not: a string converts to a
 * number only if the whole string is a number, and a list does not convert to a
 * number at all. A failed conversion is a resumable error, as with the other
 * builtins: resuming it supplies the conversion's result.
 */

/** The type name of a value, as `typeof` reports it. */
export const typeNameOf = (value: any): string => {
    if (value === null) return "null";
    if (value === undefined) return "undefined";
    switch (typeof value) {
        case "boolean":
            return "bool";
        case "number":
            return "number";
        case "bigint":
            return "bigint";
        case "string":
            return "string";
        case "symbol":
            return "symbol";
    }
    if (isArray(value)) return "list";
    if (value instanceof Map) return "map";
    if (value instanceof Set) return "set";
    if (value instanceof Bytes) return "bytes";
    if (value instanceof Module) return "module";
    if (isClassValue(value)) return "class";
    if (typeof value === "function") return "function";
    return "object";
};

/** Whether a value can be iterated: a host iterable, or its own `__iter__`. */
const isIterable = (value: any): boolean => {
    if (value === null || value === undefined) return false;
    const boxed = Object(value);
    return (
        typeof boxed[Symbol.iterator] === "function" ||
        (typeof boxed.__iter__ === "function" &&
            boxed.__iter__ !== (Object.prototype as any).__iter__)
    );
};

const predicate = (
    name: string,
    test: (value: any) => boolean,
    summary: string,
) =>
    new Builtin(
        (_ctx: Context, value: any) => test(value),
        ONE_ARG_SIG,
        `${summary}
.func ${name}(obj)
..param {any} obj - the value to test
..returns {boolean} whether obj is ${summary.charAt(0).toLowerCase()}${summary.slice(1, -1)}`,
    );

const isType =
    (typeName: string) =>
    (value: any): boolean =>
        typeNameOf(value) === typeName;

/** The resumable TypeError for a value that does not convert to `target`. */
const cannotConvert = (ctx: Context, value: any, target: string) =>
    handleError(
        ctx,
        new BTypeError("backolon.types.cannot_convert", [value, target]),
    );

/**
 * The number a string spells, in the language's own literal syntax (decimal
 * with optional fraction and exponent, or `0x`/`0b` integers), or undefined if
 * the whole trimmed string is not one. Exact where a literal would be: a long
 * digit string becomes a bigint rather than losing precision.
 */
const parseNumberString = (text: string): number | bigint | undefined => {
    const trimmed = text.trim();
    const sign = trimmed.startsWith("-")
        ? -1
        : trimmed.startsWith("+")
          ? 1
          : undefined;
    const body = sign === undefined ? trimmed : trimmed.slice(1);
    let value: number | bigint;
    if (/^0[xX][0-9a-fA-F]+$/.test(body))
        value = integerValue(body.slice(2), 16);
    else if (/^0[bB][01]+$/.test(body)) value = integerValue(body.slice(2), 2);
    else if (/^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(body))
        value = decimalValue(body);
    else return undefined;
    return sign === -1 ? -value : value;
};

/** A string that is not a number at all: a resumable ValueError. */
const badNumber = (ctx: Context, text: string) =>
    handleError(ctx, new ValueError("backolon.types.bad_number", [text]));

/**
 * `value` as a number, without the string case: a number is itself, a bigint
 * and a boolean convert, anything else is undefined here and an error at the
 * call site. Shared by to_number, to_int, and to_bigint.
 */
const numberOrUndefined = (value: any): number | bigint | undefined =>
    typeof value === "number" || typeof value === "bigint"
        ? value
        : typeof value === "boolean"
          ? +value
          : undefined;

const conversion = (
    name: string,
    convert: (ctx: Context, value: any) => any,
    summary: string,
    returns: string,
    throws: string,
) =>
    new Builtin(
        function* (ctx: Context, value: any) {
            return yield* convert(ctx, value);
        },
        ONE_ARG_SIG,
        `${summary}
.func ${name}(obj)
..param {any} obj - the value to convert
..returns ${returns}
..throws ${throws}`,
    );

const members: Record<string, Builtin<any, any>> = {
    typeof: new Builtin(
        (_ctx: Context, value: any) => Symbol.for(typeNameOf(value)),
        ONE_ARG_SIG,
        `The type of a value, as an interned symbol: '':null'', '':undefined'', '':bool'', '':number'', '':bigint'', '':string'', '':symbol'', '':list'', '':map'', '':set'', '':bytes'', '':function'', '':class'', '':module'', or '':object'' for everything else (a plain record, a class instance, a host object).
A bigint is not a number here, and a list is not an object. A class is '':class'', not '':function''; a duck-typed callable object is '':object'' ([[callable#core:types.callable]] is the can-be-called test).
.func typeof(obj)
..param {any} obj - the value whose type to name
..returns {symbol} the type name`,
    ),
    is_null: predicate("is_null", isType("null"), "Null, the ''()'' value."),
    is_undefined: predicate(
        "is_undefined",
        isType("undefined"),
        "Undefined, the ''void'' value.",
    ),
    is_bool: predicate("is_bool", isType("bool"), "A boolean."),
    is_number: predicate(
        "is_number",
        isType("number"),
        "A number (according to Javascript; a bigint is not one, see [[is_bigint]] and [[is_integer]]).",
    ),
    is_bigint: predicate(
        "is_bigint",
        isType("bigint"),
        "An exact integer too large for a double, or one a conversion produced.",
    ),
    is_integer: predicate(
        "is_integer",
        (value) =>
            typeof value === "bigint" ||
            (typeof value === "number" && Number.isInteger(value)),
        "An integer: a bigint, or a number with no fractional part.",
    ),
    is_string: predicate("is_string", isType("string"), "A string."),
    is_symbol: predicate("is_symbol", isType("symbol"), "A symbol."),
    is_list: predicate("is_list", isType("list"), "A list."),
    is_map: predicate(
        "is_map",
        isType("map"),
        "A map (''%[:]'', not a plain record).",
    ),
    is_set: predicate("is_set", isType("set"), "A set."),
    is_bytes: predicate("is_bytes", isType("bytes"), "A bytes value."),
    is_function: predicate(
        "is_function",
        isType("function"),
        "A function: a lambda, a builtin, or a host function. A class is not one (see [[is_class]]), and neither is a duck-typed callable object.",
    ),
    is_class: predicate(
        "is_class",
        isType("class"),
        "A class: one defined with [[class#core:oop.__grammar__.class]], or a host constructor. The test ''core:oop''s [[isinstance#core:oop.isinstance]] and [[issubclass#core:oop.issubclass]] apply to their class arguments.",
    ),
    is_module: predicate("is_module", isType("module"), "A module."),
    is_object: predicate(
        "is_object",
        isType("object"),
        "An object that is none of the more specific kinds: a plain record, a class instance, or a host object. A list, map, set, bytes, function, class, and module are not objects here.",
    ),
    is_iterable: predicate(
        "is_iterable",
        isIterable,
        "An iterable value: a list, string, map, set, bytes, generator, or a value with its own ''__iter__''. The test [[to_list]] and [[to_set]] apply.",
    ),
    to_bool: conversion(
        "to_bool",
        bool,
        "The truthiness of a value: [[bool#core:builtins.bool]] under this module's naming. ''false'', ''null'', ''undefined'', zero, and empty containers are falsy; a value can decide for itself with ''__bool__''.",
        "{boolean} whether obj is truthy",
        "[[TypeError]] - a ''__bool__'' returned something that is not a boolean",
    ),
    to_string: conversion(
        "to_string",
        str,
        "The string form of a value, as string interpolation produces it: a value's ''__str__'' decides, and the default is the host conversion (so a list joins with commas and a symbol reads ''Symbol(name)'').\nFor the unambiguous form, use [[repr#core:builtins.repr]].",
        "{string} the string form of obj",
        "any - whatever a ''__str__'' throws",
    ),
    to_number: conversion(
        "to_number",
        function* (ctx, value) {
            if (typeof value === "string") {
                const parsed = parseNumberString(value);
                if (parsed === undefined) return yield* badNumber(ctx, value);
                return typeof parsed === "bigint" ? Number(parsed) : parsed;
            }
            const number = numberOrUndefined(value);
            if (number === undefined)
                return yield* cannotConvert(ctx, value, "a number");
            return typeof number === "bigint" ? Number(number) : number;
        },
        "A value as a number (a double): a number is itself, a bigint converts (losing precision past what a double holds), ''true'' is 1 and ''false'' is 0, and a string is parsed, surrounding whitespace ignored.\nNothing else converts: in particular ''null'', a list, and an empty string are errors, not 0.",
        "{number} obj as a number",
        "[[ValueError]] - a string that is not a number; [[TypeError]] - a value with no numeric form",
    ),
    to_int: conversion(
        "to_int",
        function* (ctx, value) {
            let number: number | bigint | undefined;
            if (typeof value === "string") {
                number = parseNumberString(value);
                if (number === undefined) return yield* badNumber(ctx, value);
            } else {
                number = numberOrUndefined(value);
                if (number === undefined)
                    return yield* cannotConvert(ctx, value, "an integer");
            }
            if (typeof number === "bigint") return number;
            if (!Number.isFinite(number))
                return yield* cannotConvert(ctx, value, "an integer");
            return Math.trunc(number);
        },
        "A value as an integer: as [[to_number]], then truncated towards zero. A bigint stays a bigint, and a string of digits too long for a double becomes one, so no precision is lost; an infinity and [[nan#core:math.nan]] have no integer form and are errors.",
        "{number | bigint} obj as an integer",
        "[[ValueError]] - a string that is not a number; [[TypeError]] - a value with no integer form",
    ),
    to_bigint: conversion(
        "to_bigint",
        function* (ctx, value) {
            let number: number | bigint | undefined;
            if (typeof value === "string") {
                number = parseNumberString(value);
                if (number === undefined) return yield* badNumber(ctx, value);
            } else {
                number = numberOrUndefined(value);
                if (number === undefined)
                    return yield* cannotConvert(ctx, value, "a bigint");
            }
            if (typeof number === "bigint") return number;
            if (!Number.isInteger(number))
                return yield* cannotConvert(ctx, value, "a bigint");
            return BigInt(number);
        },
        "A value as an exact integer: a bigint is itself, an integral number or boolean converts, and a string is parsed as for [[to_int]] but must spell an integer. A number with a fractional part is an error, not a truncation (that is [[to_int]]).",
        "{bigint} obj as a bigint",
        "[[ValueError]] - a string that is not a number; [[TypeError]] - a value that is not an integer",
    ),
    to_list: conversion(
        "to_list",
        function* (ctx, value) {
            if (isArray(value)) return [...value];
            return yield* iterateAll(ctx, value);
        },
        "A value as a list: a list is copied, and anything iterable is materialized -- a string into its characters, a map into its ''[key, value]'' pairs, a set into its values, bytes into byte values, a generator by exhausting it.",
        "{list} obj as a list",
        "[[TypeError]] - obj is not iterable",
    ),
    to_map: conversion(
        "to_map",
        function* (ctx, value) {
            if (value instanceof Map) return new Map(value);
            if (
                value !== null &&
                typeof value === "object" &&
                !isArray(value) &&
                !(value instanceof Set) &&
                !(value instanceof Bytes) &&
                !(value instanceof Module) &&
                !isIterable(value)
            )
                return new Map(objectEntries(value));
            if (typeof value === "string" || !isIterable(value))
                return yield* cannotConvert(ctx, value, "a map");
            const map = new Map();
            for (const pair of yield* iterateAll(ctx, value)) {
                const items = isArray(pair)
                    ? pair
                    : isIterable(pair)
                      ? yield* iterateAll(ctx, pair)
                      : undefined;
                if (items === undefined || items.length !== 2)
                    return yield* cannotConvert(ctx, value, "a map");
                map.set(items[0], items[1]);
            }
            return map;
        },
        "A value as a map: a map is shallow-copied, a plain record becomes a map of its own entries, and an iterable of ''[key, value]'' pairs (a list of pairs, another map's entries) becomes a map of those pairs.",
        "{map} obj as a map",
        "[[TypeError]] - obj is not a record or an iterable of pairs",
    ),
    to_set: conversion(
        "to_set",
        function* (ctx, value) {
            if (value instanceof Set) return new Set(value);
            return new Set(yield* iterateAll(ctx, value));
        },
        "A value as a set: a set is copied, and anything iterable is materialized into one, duplicates dropped -- a string into its characters, a map into its ''[key, value]'' pairs.",
        "{set} obj as a set",
        "[[TypeError]] - obj is not iterable",
    ),
    to_symbol: conversion(
        "to_symbol",
        function* (ctx, value) {
            if (typeof value === "symbol") return value;
            if (typeof value === "string") return Symbol.for(value);
            return yield* cannotConvert(ctx, value, "a symbol");
        },
        "A value as a symbol: a symbol is itself, and a string becomes the interned symbol of that name, as '':name'' spells it.",
        "{symbol} obj as a symbol",
        "[[TypeError]] - obj is neither a string nor a symbol",
    ),
};

export const createTypesModule = (vm: BackolonVM) =>
    moduleHelper(vm, "core:types", members);

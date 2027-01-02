import { isString } from "lib0/function";
import type { gensym } from "./runtime/env";
import { stringify } from "lib0/json";

/**
 * A variable name: either a string, or a symbol (as produced by {@link gensym}).
 *
 * Note that when `Identifier`s are used as object keys, you should use
 * `Reflect.ownKeys()` instead of `Object.keys()` since the latter only returns
 * the string properties and skips symbols.
 */
export type Identifier = string | symbol;
/** Type guard for {@link Identifier}. */
export const isIdentifier = (x: unknown): x is Identifier =>
    isString(x) || typeof x === "symbol";

/**
 * Like `Object.entries(x)` but includes own symbol properties as well (it uses
 * `Reflect.ownKeys()`)
 */
export const objectEntries = <K extends Identifier, V>(
    x: Record<K, V>,
): [K, V][] => Reflect.ownKeys(x).map((k) => [k, x[k as K]!]) as [K, V][];

/**
 * Like `Object.values(x)` but includes values of own symbol properties as well
 * (it uses `Reflect.ownKeys()`)
 */
export const objectValues = <T>(x: Record<Identifier, T>): T[] =>
    Reflect.ownKeys(x).map((k) => x[k]!);

/**
 * Install shared default members on a class's prototype, so instances don't
 * each carry their own copy. Use in a static block: `static {
 * prototypeDefaults(this, { __repr__: ... }); }`, with the members declared
 * (but not initialized) on the class. Descriptors are taken from `defaults`
 * itself, so data properties land exactly as assignment would put them
 * (enumerable, writable, configurable) and accessors stay accessors.
 */
export const prototypeDefaults = <T extends object, D extends object>(
    self: abstract new (...args: any[]) => T,
    defaults: D & { [K in keyof D]: K extends keyof T ? T[K] : unknown },
): void => {
    Object.defineProperties(
        self.prototype,
        Object.getOwnPropertyDescriptors(defaults),
    );
};

/**
 * Same as `obj instanceof class_`, except it does _not_ check the
 * `Symbol.hasInstance` override on the `class_`, so it only returns true when
 * the `obj` is genuinely in the prototype chain of `class_`, and is not just a
 * virtual duck-typed instance.
 */
export const instanceofBypassingSymbolHasInstance = <T>(
    obj: unknown,
    class_: abstract new (...args: any[]) => T,
): obj is T => {
    return Function.prototype[Symbol.hasInstance].call(class_, obj);
};

/**
 * In sloppy (non-ESM) mode, the symbol methods wind up with their `this` being
 * a `Symbol` and not a `symbol`. It being boxed causes an error!
 */
const unboxSymbol = (s: symbol): symbol =>
    typeof s === "symbol" ? s : (s as unknown as symbol).valueOf();
export const isSymbolBoring = (s: symbol) =>
    Symbol.keyFor(unboxSymbol(s)) !== undefined;
export const symbolRepr = (sym: symbol) => {
    const description = unboxSymbol(sym).description ?? "";
    return `:${isSymbolBoring(sym) ? "" : ":"}${
        /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(description)
            ? description
            : `(${stringify(description)})`
    }`;
};

/**
 * Marks a bound-method wrapper (see bindFunction in runtime/class.ts); the
 * value is the function it wraps. Instance access binds every method it hands
 * out, Object.prototype's defaults included, so an identity check against a
 * default must unwrap first or it never matches.
 */
export const BOUND_METHOD = "__bound__";

/** The function a bound-method wrapper wraps, or the value itself. */
export const unboundMethod = (value: any): any =>
    value !== null &&
    (typeof value === "object" || typeof value === "function") &&
    value[BOUND_METHOD]
        ? unboundMethod(value[BOUND_METHOD])
        : value;

/** An identifier as written: a name as-is, a symbol in symbol syntax. */
export const identifierRepr = (x: Identifier): string =>
    typeof x === "string" ? x : symbolRepr(x);

export const identifierNameHelper = (
    x: Identifier | undefined,
    addSpace = " ",
) => (x === undefined ? "" : addSpace + identifierRepr(x));

import { isString } from "lib0/function";
import type { gensym } from "./runtime/env";

/**
 * A tuple of exactly `N` elements of type `T` (or a plain `T[]` when `N` is a
 * general `number`).
 */
export type Tuple<T, N extends number> = N extends N
    ? number extends N
        ? T[]
        : _TupleOf<T, N, []>
    : never;
/** Recursive builder for {@link Tuple}: prepends `T` until `R` has `N` elements. */
export type _TupleOf<
    T,
    N extends number,
    R extends unknown[],
> = R["length"] extends N ? R : _TupleOf<T, N, [T, ...R]>;

export type AnyTuple<T extends readonly unknown[], E> = {
    [I in keyof T]: E;
};

/** `T` with all `readonly` modifiers removed. */
export type Writable<T> = { -readonly [P in keyof T]: T[P] };

export type WrapUnionMembers<T> = T extends unknown ? [T] : never;
export type CombinationTupleMembers<T> = T extends []
    ? T
    : T extends [infer F, ...infer R]
      ? [...WrapUnionMembers<F>, ...CombinationTupleMembers<R>]
      : never;
export type NoDuplicateElements<T> = T extends []
    ? []
    : T extends [infer F, ...infer R]
      ? F extends R[number]
          ? never
          : [F, ...NoDuplicateElements<R>]
      : never;
export type UnionPermutations<U, L extends number> = NoDuplicateElements<
    CombinationTupleMembers<Tuple<U, L>>
>;

/** A tuple/array type with its first element removed. */
export type DropFirst<T extends any[]> = T extends [any, ...infer Rest]
    ? Rest
    : [];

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
    typeof s === "symbol" ? s : (s as unknown as Symbol).valueOf();
export const isSymbolBoring = (s: symbol) =>
    Symbol.keyFor(unboxSymbol(s)) !== undefined;
export const symbolRepr = (sym: symbol) => {
    const description = unboxSymbol(sym).description ?? "";
    return `:${isSymbolBoring(sym) ? "" : ":"}${
        /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(description)
            ? description
            : `(${JSON.stringify(description)})`
    }`;
};

/** An identifier as written: a name as-is, a symbol in symbol syntax. */
export const identifierRepr = (x: Identifier): string =>
    typeof x === "string" ? x : symbolRepr(x);

export const identifierNameHelper = (
    x: Identifier | undefined,
    addSpace = " ",
) => (x === undefined ? "" : addSpace + identifierRepr(x));

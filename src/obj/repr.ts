import { stringify } from "lib0/json";
import { type Context, type TaskGen, callValue } from "../runtime";
import { Identifier, identifierRepr, objectEntries } from "../utils";

const globalRepr = (ctx: Context): any => ctx.task.vm.builtins?.get("repr");
/**
 * The default unambiguous form of a value, behind the global `repr()` (which
 * lives in builtins.bk and owns the cycle/shared-structure tracking in its
 * `__context__` map). Container `__repr__`s format their elements by calling
 * that `repr()` back, so nested values go through the same tracking; a
 * `__repr__` called directly, with no `repr()` context active, delegates to
 * `repr()` first so the tracking still happens. Without a `repr()` in the
 * builtins module (a bare VM), elements fall back to their `__str__` form.
 */

export const reprOf = function* (ctx: Context, value: any): TaskGen<string> {
    const repr = globalRepr(ctx);
    if (repr === undefined) return String(value);
    return yield* callValue(ctx, repr, undefined, [value], true);
};
/**
 * If no repr() context is active, the string delegating this value to repr()
 * produces; otherwise undefined, meaning format it here.
 */

export const delegateToRepr = function* (
    ctx: Context,
    value: any,
): TaskGen<string | undefined> {
    const repr = globalRepr(ctx);
    if (repr === undefined || repr.__context__ !== undefined) return undefined;
    return yield* callValue(ctx, repr, undefined, [value], true);
};

export const joinReprs = function* (
    ctx: Context,
    values: readonly any[],
    join = ", ",
): TaskGen<string> {
    const parts: string[] = [];
    for (const value of values) parts.push(yield* reprOf(ctx, value));
    return parts.join(join);
};

const keyRepr = (x: Identifier) =>
    typeof x === "string" && !/^[a-z_][a-z0-9_]*$/i.test(x)
        ? stringify(x)
        : identifierRepr(x);

/**
 * The own-enumerable-properties form of an object, exactly as a plain [...]
 * collection shows itself: [key: value, ...], or [:] when empty. Values go
 * through repr() so shared/cyclic structure keeps its datum labels.
 */
export function* ownPropertiesRepr(ctx: Context, value: any): TaskGen<string> {
    const entries = objectEntries(value);
    if (entries.length === 0) return "[:]";
    const parts: string[] = [];
    for (const { 0: key, 1: entryValue } of entries) {
        if (!{}.propertyIsEnumerable.call(value, key)) continue;
        parts.push(`${keyRepr(key)}: ${yield* reprOf(ctx, entryValue)}`);
    }
    return `[${parts.join(", ")}]`;
}

/**
 * The default form of a named object with no `__repr__` of its own: <Name [key:
 * value, ...]> over its own enumerable properties. An object with none (an
 * internal-slot host value, a fieldless instance) stays plain <Name> -- there
 * is nothing the bracket form would add.
 */
export function* defaultNamedRepr(
    ctx: Context,
    value: any,
    name: string,
): TaskGen<string> {
    if (Reflect.ownKeys(value).length === 0) return `<${name}>`;
    return `<${name} ${yield* ownPropertiesRepr(ctx, value)}>`;
}

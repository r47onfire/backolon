import { type Context, type TaskGen, callValue } from "../runtime";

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

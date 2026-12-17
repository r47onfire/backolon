import type { CSTNode } from "@r47onfire/nebula";
import { BaseBackolonError, BTypeError } from "../errors/classes";
import {
    Builtin,
    NativelyCallable,
    SIGNATURE,
    type Signature,
} from "../obj/builtin_function";
import type {
    Callable,
    CallableObject,
    ConstructibleObject,
} from "../obj/protocol";
import { MacroWrapper, TailCall } from "../obj/wrapper";
import type { Context } from "./context";
import { doargs } from "./doargs";
import { handleError } from "./trycatch";
import type { TaskGen } from "./vm";

export function callValue<P extends Signature, R>(
    ctx: Context,
    f: Callable<P, R> | undefined,
    thisArg: any,
    args: readonly CSTNode<any>[],
    computed?: false,
    tail?: boolean,
): TaskGen<R>;
export function callValue<P extends Signature, R>(
    ctx: Context,
    f: Callable<P, R> | undefined,
    thisArg: any,
    args: readonly any[],
    computed: true,
    tail?: boolean,
): TaskGen<R>;
export function* callValue<P extends Signature, R>(
    ctx: Context,
    f: Callable<P, R> | undefined,
    thisArg: any,
    args: readonly any[],
    computed?: boolean,
    tail?: boolean,
): TaskGen<R> {
    const {
        0: callable,
        1: realThisArg,
        2: sig,
    } = yield* toNativeCallable(ctx, f!, thisArg);
    const { 0: finalArgs, 1: argForms } = yield* computed
        ? // Conditional hack because Typescript doesn't like boolean to a function that's
          // overloaded with one overload true and the other overload false.
          doargs(ctx, sig, args, true)
        : doargs(ctx, sig, args, false);
    // A named builtin called from source gets a function frame like a
    // Lambda's, so an error it raises -- or an interrupt thrown into it
    // while it waits, as input does -- is attributed to the builtin at its
    // call site, not to whatever form encloses the call. Form handlers and
    // other unnamed or computed calls keep the caller's context as-is.
    const runCtx =
        callable instanceof Builtin &&
        !callable.isInternal &&
        callable.name &&
        ctx.callSite
            ? ctx
                  .withArgForms(argForms)
                  .withFunctionFrame(callable.name, ctx.callSite)
            : ctx.withArgForms(argForms);
    let result: R;
    try {
        result = (yield* callable.run(
            runCtx,
            realThisArg,
            finalArgs as any,
        )) as R;
    } catch (e) {
        if (e instanceof BaseBackolonError) e.traceback ??= runCtx.traceback;
        throw e;
    }
    // A macro result takes the name of the callable that produced it, so
    // its expansion is attributed to the macro in tracebacks. A wrapper
    // that is merely passing through keeps the name it already has.
    if (
        result instanceof MacroWrapper &&
        !(callable instanceof Builtin && callable.isInternal)
    )
        result.name ??= callable.name;
    // A lambda invocation is a TailCall carrying its return token. In tail
    // position the caller (a call form) forwards it to the eval loop, which
    // trampolines it; anywhere else the caller needs the value now, so
    // unwrap it here -- that evaluates the body under its own trampoline,
    // which is also what keeps a non-tail call's frame on the stack.
    if (!tail && result instanceof TailCall && result.returnToken !== undefined)
        result = yield* callValue(ctx, result.__unwrap__, result, [], true);
    return result;
}

/**
 * Construct an instance of a value: the construction counterpart of
 * {@link callValue}. Construction is a call to the value's `__new__` with the
 * value itself as `this` (see {@link ConstructibleObject}); the arguments bind
 * against `__new__`'s signature, not the value's own, so a constructible need
 * not be callable at all.
 */
export function constructValue<P extends Signature, R>(
    ctx: Context,
    f: Callable<P, R> | ConstructibleObject<P, R> | undefined,
    args: readonly CSTNode<any>[],
    computed?: false,
    tail?: boolean,
): TaskGen<R>;
export function constructValue<P extends Signature, R>(
    ctx: Context,
    f: Callable<P, R> | ConstructibleObject<P, R> | undefined,
    args: readonly any[],
    computed: true,
    tail?: boolean,
): TaskGen<R>;
export function* constructValue<P extends Signature, R>(
    ctx: Context,
    f: Callable<P, R> | ConstructibleObject<P, R> | undefined,
    args: readonly any[],
    computed?: boolean,
    tail?: boolean,
): TaskGen<R> {
    // Python-style: construction is a call to the value's `__new__`,
    // with the value itself as `this`, and whatever it returns is the
    // instance. The implementation of `__new__` handles finding the prototype
    // or constructing the Proxy to fake multiple inheritance or whatever else
    // is needed.
    const newMethod = (f as ConstructibleObject<P, R> | null)?.__new__;
    if (
        newMethod === null ||
        newMethod === undefined ||
        (typeof newMethod !== "object" && typeof newMethod !== "function")
    )
        return yield* handleError(
            ctx,
            new BTypeError("backolon.call.not_constructible", [f]),
        );
    return yield* callValue(ctx, newMethod, f, args, computed as any, tail);
}

/**
 * Resolve a callable synchronously to the native implementation at the bottom
 * of its `__call__` chain, with the `this` that implementation runs with (the
 * layer above it, or `thisArg` when the callee is already native). Returns the
 * error a call would raise instead when the chain cycles or bottoms out at
 * something not callable.
 */
export const resolveNativeCallable = (
    callee: unknown,
    thisArg: unknown,
):
    | { native: NativelyCallable<any, unknown>; parent: unknown }
    | { error: BTypeError } => {
    let parent: unknown = thisArg;
    let current: unknown = callee;
    const seen: unknown[] = [];
    for (;;) {
        if (seen.includes(current))
            return {
                error: new BTypeError("backolon.call.implemented_by_self", [
                    callee,
                    seen,
                ]),
            };
        seen.push(current);
        if (current instanceof NativelyCallable)
            return { native: current, parent };
        parent = current;
        // (a null or undefined callee has no `__call__` to read; the
        // check below turns it into the not-callable error)
        current = (current as CallableObject<any, any> | null)?.__call__;
        if (
            current === null ||
            (typeof current !== "object" && typeof current !== "function")
        )
            return {
                error: new BTypeError("backolon.call.not_callable", [callee]),
            };
    }
};

/**
 * Determine a callable's implementation by following the `__call__` chain down
 * to the native implementation at the bottom (a {@link NativelyCallable}).
 * Everything callable bottoms out at such an implementation, and the bottom is
 * the one place that knows how the call is bound; layers in between declare
 * nothing.
 */
export function* toNativeCallable<P extends Signature>(
    ctx: Context,
    callee: Callable<P, any>,
    thisArg: any,
): TaskGen<[NativelyCallable<P, unknown>, unknown, P]> {
    let current: unknown = callee;
    for (;;) {
        const resolved = resolveNativeCallable(current, thisArg);
        if ("native" in resolved)
            return [
                resolved.native as NativelyCallable<P, unknown>,
                resolved.parent,
                resolved.native[SIGNATURE] as P,
            ];
        current = yield* handleError(ctx, resolved.error);
    }
}

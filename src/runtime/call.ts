import type { CSTNode } from "@r47onfire/nebula";
import { BTypeError } from "../errors/classes";
import {
    NativelyCallable,
    SIGNATURE,
    type Signature,
} from "../obj/builtin_function";
import type { Callable, CallableObject } from "../obj/protocol";
import { MacroWrapper } from "../obj/wrapper";
import type { Context } from "./context";
import { doargs } from "./doargs";
import { handleError } from "./trycatch";
import type { TaskGen } from "./vm";

export function callValue<P extends Signature, R>(
    ctx: Context,
    f: Callable<P, R> | undefined,
    thisArg: any,
    args: CSTNode<any>[],
    computed?: false,
): TaskGen<R>;
export function callValue<P extends Signature, R>(
    ctx: Context,
    f: Callable<P, R> | undefined,
    thisArg: any,
    args: any[],
    computed: true,
): TaskGen<R>;
export function* callValue<P extends Signature, R>(
    ctx: Context,
    f: Callable<P, R> | undefined,
    thisArg: any,
    args: any[],
    computed?: boolean,
): TaskGen<R> {
    const {
        0: callable,
        1: realThisArg,
        2: sig,
    } = yield* toNativeCallable(ctx, f!, thisArg);
    const finalArgs: any[] = yield* computed
        ? // Conditional hack because Typescript doesn't like boolean to a function that's
          // overloaded with one overload true and the other overload false.
          doargs(ctx, sig, args, true)
        : doargs(ctx, sig, args, false);
    const result = (yield* callable.run(
        ctx,
        realThisArg,
        finalArgs as any,
    )) as R;
    // A macro result takes the name of the callable that produced it, so
    // its expansion is attributed to the macro in tracebacks. A wrapper
    // that is merely passing through keeps the name it already has.
    if (result instanceof MacroWrapper) result.name ??= callable.name;
    return result;
}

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
    let parent: unknown = thisArg;
    let current: unknown = callee;
    const seen: unknown[] = [];
    for (;;) {
        if (seen.includes(current)) {
            current = yield* handleError(
                ctx,
                new BTypeError("backolon.call.implemented_by_self", [
                    callee,
                    seen,
                ]),
            );
        }

        seen.push(current);
        if (current instanceof NativelyCallable)
            return [current, parent, current[SIGNATURE]];
        parent = current;
        current = (current as CallableObject<any, any>).__call__;
        if (
            current === null ||
            (typeof current !== "object" && typeof current !== "function")
        )
            current = yield* handleError(
                ctx,
                new BTypeError("backolon.call.not_callable", [callee]),
            );
    }
}

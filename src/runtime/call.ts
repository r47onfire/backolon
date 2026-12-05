import type { LinkedList } from "@r47onfire/game-math";
import type { CSTNode } from "@r47onfire/nebula";
import { BTypeError, type StackTreeNode } from "../errors";
import {
    NativelyCallable,
    SIGNATURE,
    type Callable,
    type CallableObject,
    type Signature,
} from "../obj";
import { doargs } from "./doargs";
import type { Env } from "./env";
import { handleError, type TryCatchHandler } from "./trycatch";
import type { Task, TaskGen } from "./vm";

export function callValue<P extends Signature, R>(
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    f: Callable<P, R> | undefined,
    thisArg: any,
    args: CSTNode<any>[],
    computed?: false,
): TaskGen<R>;
export function callValue<P extends Signature, R>(
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    f: Callable<P, R> | undefined,
    thisArg: any,
    args: any[],
    computed: true,
): TaskGen<R>;
export function* callValue<P extends Signature, R>(
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    f: Callable<P, R> | undefined,
    thisArg: any,
    args: any[],
    computed?: boolean,
): TaskGen<R> {
    const {
        0: callable,
        1: realThisArg,
        2: sig,
    } = yield* toNativeCallable(task, env, traceback, handlers, f!, thisArg);
    const finalArgs: any[] = yield* computed
        ? // Conditional hack because Typescript doesn't like boolean to a function that's
          // overloaded with one overload true and the other overload false.
          doargs(task, env, traceback, handlers, sig, args, true)
        : doargs(task, env, traceback, handlers, sig, args, false);
    return (yield* callable.run(
        task,
        env,
        traceback,
        handlers,
        realThisArg,
        finalArgs as any,
    )) as R;
}

/**
 * Determine a callable's implementation by following the `__call__` chain down
 * to the native implementation at the bottom (a {@link NativelyCallable}).
 * Everything callable bottoms out at such an implementation, and the bottom is
 * the one place that knows how the call is bound; layers in between declare
 * nothing.
 */
export function* toNativeCallable<P extends Signature>(
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    callee: Callable<P, any>,
    thisArg: any,
): TaskGen<[NativelyCallable<P, unknown>, unknown, P]> {
    let parent: unknown = thisArg;
    let current: unknown = callee;
    const seen: unknown[] = [];
    for (;;) {
        if (seen.includes(current)) {
            current = yield* handleError(
                task,
                env,
                traceback,
                handlers,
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
                task,
                env,
                traceback,
                handlers,
                new BTypeError("backolon.call.not_callable", [callee]),
            );
    }
}

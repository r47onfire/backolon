import {
    BaseBackolonError,
    BTypeError,
    RecursionError,
    RuntimeError,
} from "../errors/classes";
import { ARGUMENTS_SIG, Builtin } from "../obj/builtin_function";
import type { Callable } from "../obj/protocol";
import type { Identifier } from "../utils";
import { BLOCK_SIG } from "./block";
import { callValue } from "./call";
import type { Context } from "./context";
import { ControlExtent, ControlToken, Signal } from "./signal";
import type { TaskGen } from "./vm";

export interface TryCatchHandler {
    /** Used for `instanceof` testing to run the handler. */
    cls: abstract new (...args: unknown[]) => BaseBackolonError;
    handler: Callable<typeof BLOCK_SIG, unknown>;
    /**
     * For a handler registered by a `try` form, the identity of that try
     * execution. If the handler block finishes normally the error counts as
     * handled and the try completes with the block's value. Internal handlers
     * (the `with` form's `__exit__` presentation) have no tag.
     */
    tag?: ControlToken;
    /** The name the error is bound to in the handler block, if any. */
    name?: Identifier;
}

/**
 * Thrown (as a plain Javascript error) when a `try` handler block finishes
 * normally: the error is handled, so the operation that raised it is abandoned
 * and the `try` it belongs to (identified by the tag) completes with the
 * block's value.
 */
export class Handled extends Signal {
    constructor(
        tag: ControlToken,
        readonly value: any,
    ) {
        super(tag);
    }
}

/** Thrown by a handler block's `resume`: resumes the error site. */
class Resume extends Signal {
    constructor(
        tag: ControlToken,
        readonly value: any,
    ) {
        super(tag);
    }
}

/**
 * Run a `try` handler's block with the error and a `resume` function in scope.
 * `resume` is supplied by the caller because what it can do depends on whether
 * the error site is still on the stack to be resumed.
 */
function* runHandlerBlock(
    ctx: Context,
    entry: TryCatchHandler,
    error: BaseBackolonError,
    resume: Builtin<any, any>,
): TaskGen<any> {
    const scope = new Map<Identifier, any>();
    scope.set("resume", resume);
    if (entry.name !== undefined) scope.set(entry.name, error);
    return yield* callValue(ctx, entry.handler, undefined, [scope], true);
}

/**
 * Upgrade a foreign throw -- a raw Javascript error out of a host function, a
 * builtin, or an audit hook -- to a `backolon.eval.panic` error. Backolon
 * errors pass through unchanged, and so do the internal control-flow
 * {@link Signal}s, which are not actually errors.
 */
export const upgradeError = (e: unknown): BaseBackolonError | Signal =>
    e instanceof BaseBackolonError || e instanceof Signal
        ? e
        : // no regex here: compiling one at the bottom of an exhausted
          // stack can itself overflow ("Invalid regular expression:
          // /call stack|recursion/i: Stack overflow")
          e instanceof Error &&
            (e.message.includes("call stack") ||
                e.message.includes("Stack overflow") ||
                e.message.includes("recursion"))
          ? new RecursionError(
                "backolon.eval.recursion_limit",
                [],
                undefined,
                [],
                { cause: e },
            )
          : new RuntimeError("backolon.eval.panic", [e], undefined, [], {
                cause: e,
            });

/**
 * Call a non-local exit function (`return`/`break`/`continue`): while its
 * extent is alive, throw its signal; once the function call or loop it belongs
 * to has finished, it is a catchable runtime error at the call site instead --
 * these are not first-class continuations. A handler that resumes makes the
 * exit call return the resume value.
 */
export function* exitControl(
    ctx: Context,
    token: ControlToken,
    makeSignal: () => Signal,
): TaskGen<any> {
    if (!token.alive) return yield* handleError(ctx, token.staleError());
    throw makeSignal();
}

/**
 * Throws an error into Backolon code, without unwinding the call stack, so that
 * error handlers can decide what happens: a `try` handler block that calls its
 * injected `resume(value)` resumes the error site with that value; a block that
 * finishes any other way has handled the error, and the `try` completes with
 * the block's value instead.
 *
 * If nothing handles the error, _then_ the error is thrown as a Javascript
 * error.
 */
export function* handleError(
    ctx: Context,
    error: BaseBackolonError,
): TaskGen<any> {
    error.traceback ??= ctx.traceback;

    for (let n = ctx.handlers; n; n = n.next) {
        const entry = n.value;
        if (!(error instanceof entry.cls)) continue;
        const rest = ctx.setHandlers(n.next);
        if (entry.tag === undefined)
            // An internal handler: its result is the resume value.
            return yield* callValue(
                rest,
                entry.handler,
                undefined,
                [error],
                true,
            );
        const tag = entry.tag;
        const resumeTag = new ControlToken("resume", "error handler");
        resumeTag.extent = new ControlExtent();
        const resume = new Builtin(function* (c: Context, args: any[]) {
            return yield* exitControl(
                c,
                resumeTag,
                () => new Resume(resumeTag, args[0] ?? null),
            );
        }, ARGUMENTS_SIG);
        try {
            const value = yield* runHandlerBlock(rest, entry, error, resume);
            // The block finished without resuming: the error is handled
            // and the operation that raised it does not continue.
            throw new Handled(tag, value);
        } catch (e) {
            if (e instanceof Resume && e.tag === resumeTag) return e.value;
            throw e;
        } finally {
            resumeTag.extent.alive = false;
        }
    }
    throw error;
}

/**
 * Run a `try` handler for an error that reached the `try` as a thrown
 * Javascript error rather than through `handleError`. Since the Javascript
 * error has already unwound the stack, the injected `resume` just throws an
 * error of its own.
 */
export function* runThrownHandler(
    ctx: Context,
    entry: TryCatchHandler,
    error: BaseBackolonError,
): TaskGen<any> {
    const resume = new Builtin(function* (c: Context) {
        return yield* handleError(
            c,
            new BTypeError("backolon.trycatch.resume_without_site", [error]),
        );
    }, ARGUMENTS_SIG);
    return yield* runHandlerBlock(ctx, entry, error, resume);
}

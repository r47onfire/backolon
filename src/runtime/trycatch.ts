import type { BaseBackolonError } from "../errors";
import type { Builtin } from "../obj/builtin_function";
import type { BLOCK_SIG } from "./block";
import { callValue } from "./call";
import type { Context } from "./context";
import type { TaskGen } from "./vm";

export interface TryCatchHandler {
    /** Used for `instanceof` testing to run the handler. */
    cls: abstract new (...args: unknown[]) => BaseBackolonError;
    handler: Builtin<typeof BLOCK_SIG, unknown>;
}

/**
 * Throws an error into Backolon code, without unwinding the call stack, so that
 * error handlers can resume the error site with a replacement result.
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
        const { cls, handler } = n.value;
        if (error instanceof cls) {
            return yield* callValue(
                ctx.setHandlers(n.next),
                handler,
                undefined,
                [error],
                true,
            );
        }
    }
    throw error;
}

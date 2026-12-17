import { RuntimeError } from "../errors/classes";
import type { Context } from "./context";

/**
 * The dynamic extent a control token belongs to: one trampoline phase of an
 * eval loop (for `return`), or one loop execution (for `break`/`continue`).
 * When the extent ends, every token pointing at it is marked stale (and using
 * it then throws an error immediately instead of crashing the Backolon
 * interpreter).
 */
export class ControlExtent {
    alive = true;
}

/**
 * Identity of one non-local exit: a lambda invocation's `return`, or a loop's
 * `break`/`continue`. The function handed to Backolon code closes over its
 * token; calling it while its extent is alive throws the matching
 * {@link Signal}, and calling it afterwards -- the function has already
 * returned, the loop has already finished -- is a plain runtime error instead
 * of a signal escaping to nowhere. These are not first-class continuations.
 */
export class ControlToken {
    extent?: ControlExtent;
    constructor(
        /** The Backolon name of the exit function: return/break/continue. */
        readonly name: string,
        /** What has finished when the token is stale, for the message. */
        readonly ownerKind: string,
    ) {}
    get alive(): boolean {
        // No extent yet means the body has not started running; the exit
        // function is only reachable from inside the body, so treat it as
        // alive and let the signal find its trampoline.
        return this.extent?.alive ?? true;
    }
    /** The error for calling this token's exit function while stale. */
    staleError(): RuntimeError {
        return new RuntimeError("backolon.eval.stale_control", [
            this.name,
            this.ownerKind,
        ]);
    }
}

/** Special error that represents a non-local control flow action. */
export class Signal extends Error {
    /** Traceback at the throw site, for a signal that escapes its extent. */
    traceback?: Context["traceback"];
    constructor(readonly tag: ControlToken) {
        super();
    }
    /**
     * If this signal escaped every extent that could catch it (a stored
     * `return` called while its generator is parked, say), the runtime error it
     * should surface as instead of a raw Javascript stack.
     */
    staleError(): RuntimeError | undefined {
        const error = this.tag.staleError();
        error.traceback = this.traceback ?? null;
        return error;
    }
}

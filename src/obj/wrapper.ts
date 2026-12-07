import type { CSTNode } from "@r47onfire/nebula";
import { StackEntryKind } from "../errors";
import { callValue } from "../runtime/call";
import type { Context } from "../runtime/context";
import type { Env } from "../runtime/env";
import type { TaskGen } from "../runtime/vm";
import { Builtin, NO_ARGS_SIG } from "./builtin_function";
import { Ref } from "./ref";

/**
 * A value that wraps another value: produces the wrapped value from
 * {@link __unwrap__}. {@link Task.eval} unwraps every value it returns, unless
 * the wrapper is an instance of a wrapper class the caller is prepared to
 * receive.
 */

export abstract class Wrapper {
    /**
     * Produce the wrapped value.
     *
     * The default value is a {@link Builtin} that simply calls {@link unwrap}; a
     * subclass may replace it with another {@link Callable} after `super()`.
     */
    readonly __unwrap__ = new Builtin((ctx) => this.unwrap(ctx), NO_ARGS_SIG);
    constructor() {}
    protected abstract unwrap(ctx: Context): TaskGen<any>;
}
/**
 * Whether a value is a wrapper: it carries both a **tag** property and an
 * **unwrap**. The tag is a plain property, never computed, so probing a value
 * for wrapper-ness does not run code.
 */

export const isWrapper = (x: unknown): x is Wrapper =>
    x !== null &&
    (typeof x === "object" || typeof x === "function") &&
    "__unwrap__" in x;
/**
 * A form's run handler returns this to say "my value is this other form's
 * value" -- a parenthesized form's inner form, a sequence block's last form, a
 * let's bindings. {@link Task.eval} handles it specially and evaluates the
 * wrapped form on the spot, with the whitelist the original caller passed, so a
 * wrapper the inner form produces reaches that caller instead of being
 * unexpectedly unwrapped on the way through.
 *
 * {@link TailCall.__unwrap__} is the same evaluation with no whitelist, for any
 * path that unwraps it outside of eval's inline handling.
 */

export class TailCall extends Wrapper {
    constructor(
        /** The form to evaluate in the returning form's place. */
        readonly form: CSTNode<any>,
        /** The environment to evaluate it in (a forwarder may cross scopes). */
        readonly env: Env,
    ) {
        super();
    }
    protected *unwrap(ctx: Context): TaskGen<any> {
        return yield* ctx.task.eval(this.form, ctx.setEnv(this.env), []);
    }
}
/**
 * A form produced as the result of a macro call. Evaluation unwraps it by
 * evaluating the form in the environment of the code that received it -- the
 * expansion happens where the result lands, not where it was made -- under a
 * MACRO_EXPANSION_RESULT traceback frame. A callable that wants its result
 * treated as code to expand (rather than as a value) returns one of these.
 */

export class MacroWrapper extends Wrapper {
    name?: string;
    constructor(
        /** The form to evaluate in the receiving code's place. */
        readonly form: CSTNode<any>,
    ) {
        super();
    }
    protected *unwrap(ctx: Context): TaskGen<any> {
        return yield* ctx.task.eval(
            this.form,
            ctx.addTraceback(
                this.name,
                this.form.span,
                StackEntryKind.MACRO_EXPANSION_RESULT,
            ),
            [],
        );
    }
}

/**
 * The wrapper a location-producing form evaluates to: evaluation reads it (its
 * unwrap is the reference's `__get__`), while a caller that whitelists wrappers
 * -- the assignment machinery -- receives it whole and resolves it back to the
 * reference inside.
 */
export class RefWrapper extends Wrapper {
    constructor(readonly ref: Ref) {
        super();
    }
    protected *unwrap(ctx: Context): TaskGen<any> {
        return yield* callValue(ctx, this.ref.__get__, this.ref, []);
    }
}

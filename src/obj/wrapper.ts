import type { CSTNode } from "@r47onfire/nebula";
import { StackEntryKind } from "../errors";
import { callValue } from "../runtime/call";
import type { Context } from "../runtime/context";
import type { Env } from "../runtime/env";
import { Return } from "../runtime/lambda";
import { ControlExtent, type ControlToken } from "../runtime/signal";
import type { TaskGen } from "../runtime/vm";
import { Identifier, prototypeDefaults } from "../utils";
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
     *
     * Unwrapping adopts the traceback of the context the wrapper was created
     * in, if it carries one: the wrapped value was produced there, so an error
     * reading it blames the producing form, not whatever later code happened to
     * unwrap it. The unwrap site's handlers and environment still apply -- only
     * the traceback is the creation point's.
     */
    declare __unwrap__: Builtin<typeof NO_ARGS_SIG, any>;
    static {
        prototypeDefaults(this, {
            __unwrap__: new Builtin(function (this: Wrapper, ctx) {
                return this.unwrap(
                    this.ctx ? ctx.setTraceback(this.ctx.traceback) : ctx,
                );
            }, NO_ARGS_SIG),
        });
    }
    constructor(
        /**
         * The context the wrapper was created in, if any. A form's run handler
         * receives a context already carrying that form's traceback frame, so
         * passing it through is all a producing form has to do. Wrappers
         * created outside of a builtin (rare, but possible), with no producing
         * form, omit it and unwrap under the unwrap site's traceback.
         */
        readonly ctx?: Context,
    ) {}
    protected abstract unwrap(ctx: Context): TaskGen<any>;
    /**
     * What a caller that whitelisted this wrapper class receives.
     *
     * In general, wrappers that carry other metadata beyond the wrapped object
     * should return themselves from here (which is the default); if there is no
     * extra metadata (such as with {@link RefWrapper}) then it should return the
     * wrapped object from here.
     */
    asReceived(): any {
        return this;
    }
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
        ctx?: Context,
        /**
         * The return token of the lambda invocation whose body this is, when
         * this tail call is a lambda invocation rather than a form merely
         * forwarding another form. The eval loop that trampolines it collects
         * the token, so a `return` for that invocation -- or for any earlier
         * invocation tail-called into it, whose token the same loop also
         * collected -- ends the whole trampoline with the returned value. A
         * forwarding form's TailCall has no token.
         */
        readonly returnToken?: ControlToken,
    ) {
        super(ctx);
    }
    protected *unwrap(ctx: Context): TaskGen<any> {
        // Unwrapping outside an eval trampoline (a host caller that needs the
        // value now): evaluate the body here, whitelisting MacroWrapper as a
        // lambda body evaluation always has, and catch this invocation's own
        // return. A return for some outer invocation is not ours to catch.
        // This invocation's extent: a stored `return` goes stale the
        // moment unwrapping finishes, however it finishes.
        if (this.returnToken !== undefined)
            this.returnToken.extent = new ControlExtent();
        try {
            return yield* ctx.task.eval(
                this.form,
                ctx
                    .setScope(this.env)
                    .setMode(this.ctx ? this.ctx.mode : ctx.mode),
                this.returnToken !== undefined ? [MacroWrapper] : [],
            );
        } catch (e) {
            if (
                e instanceof Return &&
                this.returnToken !== undefined &&
                e.tag === this.returnToken
            )
                return e.value;
            throw e;
        } finally {
            if (this.returnToken?.extent !== undefined)
                this.returnToken.extent.alive = false;
        }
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
    declare name?: Identifier;
    constructor(
        /** The form to evaluate in the receiving code's place. */
        readonly form: CSTNode<any>,
        ctx?: Context,
    ) {
        super(ctx);
    }
    protected *unwrap(ctx: Context): TaskGen<any> {
        return yield* ctx.task.eval(
            this.form,
            // the expansion is a Backolon form, wherever it lands: clear
            // any foreign grammar mode the receiving evaluation was in
            ctx
                .addTraceback(
                    this.name,
                    this.form.span,
                    StackEntryKind.MACRO_EXPANSION_RESULT,
                )
                .setMode(null),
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
    constructor(
        readonly ref: Ref,
        ctx?: Context,
    ) {
        super(ctx);
    }
    protected *unwrap(ctx: Context): TaskGen<any> {
        return yield* callValue(ctx, this.ref.__get__, this.ref, []);
    }
    override asReceived(): Ref {
        return this.ref;
    }
}

/**
 * The wrapper a simple `let` evaluates to: the references it declared, plus the
 * let's value (the last binding's value). Evaluation unwraps it to that value,
 * so a `let` in a value position behaves exactly as before; a caller that
 * whitelists wrappers -- `export`, so `export let x = 1` exports x -- receives
 * the declared references whole.
 */
export class LetWrapper extends Wrapper {
    constructor(
        /** The locations the let declared, in declaration order. */
        readonly refs: readonly Ref[],
        /** The let's value: the last binding's value. */
        readonly value: any,
        ctx?: Context,
    ) {
        super(ctx);
    }
    protected *unwrap(_ctx: Context): TaskGen<any> {
        return this.value;
    }
}

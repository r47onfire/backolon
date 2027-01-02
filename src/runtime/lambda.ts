import type { CSTNode } from "@r47onfire/nebula";
import { StackEntryKind } from "../errors/compress";
import {
    ARGUMENTS_SIG,
    Builtin,
    NativelyCallable,
    NO_ARGS_SIG,
    ONE_ARG_SIG,
    SIGNATURE,
    type Signature,
} from "../obj/builtin_function";
import { HasRepr, Nameable } from "../obj/protocol";
import { TailCall } from "../obj/wrapper";
import {
    type Identifier,
    identifierNameHelper,
    prototypeDefaults,
} from "../utils";
import type { Context } from "./context";
import { Env } from "./env";
import { ControlToken, Signal } from "./signal";
import { exitControl } from "./trycatch";
import type { BackolonVM, TaskGen } from "./vm";

/**
 * The environment key a lambda's `this` is bound under for the duration of an
 * invocation, so `@` forms in the body can reach it.
 */
export const THIS_KEY = Symbol("@this");

/**
 * Thrown by a lambda invocation's `return` function. The token identifies the
 * invocation being returned from; whoever trampolines that invocation (the eval
 * loop that collected its token from a TailCall, or the TailCall's own unwrap)
 * catches it and yields the value.
 */
export class Return extends Signal {
    constructor(
        tag: ControlToken,
        readonly value: any,
    ) {
        super(tag);
    }
}

/**
 * A Backolon function implemented as a body form and the signature its `fn`
 * declared, closed over the environment it was defined in.
 *
 * A Lambda is a {@link NativelyCallable}, so `typeof lambda === "function"`.
 */
const IS_INTERNAL = Symbol("isInternal");

export class Lambda
    extends NativelyCallable<Signature, any>
    implements Nameable, HasRepr
{
    declare [IS_INTERNAL]: boolean;
    declare __name__: string | undefined;

    constructor(
        /** The form the lambda evaluates per invocation. */
        readonly body: CSTNode<any>,
        /** The environment the lambda was defined in. */
        readonly closureEnv: Env,
        /**
         * The VM the lambda was defined on; enables Javascript->Backolon
         * calling.
         */
        readonly vm: BackolonVM,
        signature: Signature,
        doc?: string,
        /**
         * Distributes an argument into a parameter's destructuring pattern (see
         * {@link SignatureParam.pattern}) in the invocation scope. Injected by
         * the `fn` form to prevent circular import problems.
         */
        readonly destructurePattern?: (
            ctx: Context,
            pattern: CSTNode<any>,
            value: any,
        ) => TaskGen<any>,
    ) {
        super(signature, doc);
    }

    internal(): this {
        this[IS_INTERNAL] = true;
        return this;
    }

    *run(ctx: Context, thisArg: any, realArgs: any[]): TaskGen<any> {
        const { head, tail, posRest, kwRest } = this[SIGNATURE];
        const bindings = new Map<Identifier, any>();
        bindings.set(THIS_KEY, thisArg);
        let i = 0;
        let j;
        for (j = 0; j < head.length; j++) bindings.set(head[j]!, realArgs[i++]);
        if (posRest !== undefined) bindings.set(posRest, realArgs[i++]);
        for (j = 0; j < tail.length; j++) bindings.set(tail[j]!, realArgs[i++]);
        if (kwRest !== undefined) bindings.set(kwRest, realArgs[i++]);
        // Every invocation gets a `return` function of its own, tagged with
        // the invocation, that abandons the body with a value.
        const tag = new ControlToken("return", "function call");
        if (!this[IS_INTERNAL]) {
            bindings.set(
                "return",
                new Builtin(function* (ctx: Context, args: any[]) {
                    return yield* exitControl(
                        ctx,
                        tag,
                        () => new Return(tag, args.length > 0 ? args[0] : null),
                    );
                }, ARGUMENTS_SIG),
            );
        }
        const bodyCtx = ctx
            .withFunctionFrame(
                this.name,
                ctx.callSite ?? this.body.span,
                this[IS_INTERNAL]
                    ? StackEntryKind.CONTROL_FLOW
                    : StackEntryKind.FUNCTION,
            )
            .setScope(new Env([this.closureEnv], bindings))
            // a lambda body is Backolon forms, whatever grammar mode the
            // caller was evaluating in (a foreign rule's run handler is
            // Backolon code; it re-enters its grammar with ctx.eval)
            .setMode(null);
        // Destructuring parameters distribute their argument into the
        // pattern in the invocation scope -- declaring the pattern's
        // names, assigning its @member/^member/member targets -- and do
        // not also bind the parameter's own name, so fn(@x) assigns @x
        // without shadowing an outer x.
        for (const name of [...head, ...tail]) {
            const pattern = this[SIGNATURE].byName[name]?.pattern;
            if (pattern === undefined) continue;
            const value = bindings.get(name);
            bindings.delete(name);
            yield* this.destructurePattern!(bodyCtx, pattern, value);
        }

        // Tail-call optimization, yayyy!!
        return new TailCall(
            this.body,
            bodyCtx.scope,
            bodyCtx,
            this[IS_INTERNAL] ? undefined : tag,
        );
    }

    /** Javascript calling into Backolon: run the invocation to completion. */
    __invoke(...args: any[]): any {
        return this.vm.call(this, undefined, args, this.closureEnv);
    }
    declare __set_name__: Builtin<typeof ONE_ARG_SIG, void>;
    static {
        prototypeDefaults(this, {
            [IS_INTERNAL]: false,
            __set_name__: new Builtin(function* (this: Lambda, ctx, arg) {
                // __name__ follows the latest assignment; the frame /
                // repr name is the first name it was given, as with
                // any other callable.
                this.__name__ = arg as string;
                if (typeof arg === "string") this.name ??= arg;
            }, ONE_ARG_SIG),
            __repr__: new Builtin(function* (this: Lambda) {
                return `<function${identifierNameHelper(this.name)}>`;
            }, NO_ARGS_SIG),
        });
    }
}

import type { CSTNode } from "@r47onfire/nebula";
import { StackEntryKind } from "../errors/compress";
import {
    ARGUMENTS_SIG,
    Builtin,
    NativelyCallable,
    ONE_ARG_SIG,
    SIGNATURE,
    type Signature,
} from "../obj/builtin_function";
import { Nameable } from "../obj/protocol";
import { MacroWrapper, TailCall } from "../obj/wrapper";
import type { Identifier } from "../utils";
import type { Context } from "./context";
import { Env, gensym } from "./env";
import { Signal } from "./signal";
import type { BackolonVM, TaskGen } from "./vm";

/**
 * The environment key a lambda's `this` is bound under for the duration of an
 * invocation, so `@` forms in the body can reach it.
 */
export const THIS_KEY = Symbol("@this");

/** Thrown by a lambda's `return` function. */
class Return extends Signal {
    constructor(
        tag: symbol,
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
export class Lambda
    extends NativelyCallable<Signature, any>
    implements Nameable
{
    #isInternal = false;
    __name__: string | undefined;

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
    ) {
        super(signature, doc);
    }

    internal(): this {
        this.#isInternal = true;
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
        const tag = gensym("return");
        if (!this.#isInternal) {
            bindings.set(
                "return",
                new Builtin((_ctx: Context, args: any[]) => {
                    throw new Return(tag, args.length > 0 ? args[0] : null);
                }, ARGUMENTS_SIG),
            );
        }
        const curTB = ctx.traceback?.value;
        const droppedTB = ctx.traceback?.next;
        const canDrop =
            curTB &&
            curTB.leaf &&
            curTB.kind === StackEntryKind.CONTROL_FLOW &&
            curTB.name === "call";
        const bodyCtx = (canDrop ? ctx.setTraceback(droppedTB!) : ctx)
            .addTraceback(
                this.name,
                ctx.callSite ?? this.body.span,
                this.#isInternal
                    ? StackEntryKind.CONTROL_FLOW
                    : StackEntryKind.FUNCTION,
            )
            .setEnv(new Env([this.closureEnv], bindings));

        if (this.#isInternal) {
            // No return, so just TCO it I guess?
            return new TailCall(this.body, bodyCtx.env, bodyCtx);
        }

        let result: any;
        try {
            result = yield* ctx.task.eval(this.body, bodyCtx, [MacroWrapper]);
        } catch (e) {
            if (e instanceof Return && e.tag === tag) result = e.value;
            else throw e;
        }
        return result;
    }

    /** Javascript calling into Backolon: run the invocation to completion. */
    __invoke(...args: any[]): any {
        return this.vm.call(this, undefined, args, this.closureEnv);
    }
    __set_name__ = new Builtin(function* (this: Lambda, ctx, arg) {
        this.__name__ = arg as string;
    }, ONE_ARG_SIG);
}

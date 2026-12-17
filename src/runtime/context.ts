import { LinkedList_push, type LinkedList } from "@r47onfire/game-math";
import type { CSTNode, Span } from "@r47onfire/nebula";
import { StackEntryKind, type StackTreeNode, tbAdd } from "../errors/compress";
import type { Identifier } from "../utils";
import type { Env } from "./env";
import type { TryCatchHandler } from "./trycatch";
import type { Task } from "./vm";

/**
 * The argument forms a call's parameters were bound from, by parameter name. A
 * rest parameter's entry is the forms its items came from, in order, with
 * undefined for items that arrived as computed values (a splat's items); a
 * parameter filled entirely from computed values has no entry.
 */
export type ArgForms = ReadonlyMap<
    Identifier,
    CSTNode<any> | readonly (CSTNode<any> | undefined)[] | undefined
>;

/**
 * The {@link Task} being run, the {@link Env} it runs in, the traceback
 * accumulated so far, and the error handlers in force.
 *
 * A context is immutable -- it is frozen on creation, and the operations that
 * conceptually extend it ({@link Context.setEnv}, {@link Context.addTraceback},
 * {@link Context.addHandler}) return a new context and leave the original alone.
 * A context is therefore only ever extended at the points where its contents
 * actually change -- a new environment, a new stack entry, a new handler -- and
 * a context captured at one point of the evaluation describes that point
 * forever.
 */
export class Context {
    constructor(
        readonly task: Task,
        readonly env: Env,
        readonly traceback: LinkedList<StackTreeNode>,
        readonly handlers: LinkedList<TryCatchHandler>,
        /** Where the call currently being made was written, if known. */
        readonly callSite: Span | null = null,
        /**
         * The argument forms the current call's parameters were bound from (see
         * doargs). Null for a computed call.
         */
        readonly argForms: ArgForms | null = null,
    ) {
        Object.freeze(this);
    }
    /** Change the execution environment */
    setEnv(env: Env): Context {
        if (env === this.env) return this;
        return new Context(
            this.task,
            env,
            this.traceback,
            this.handlers,
            this.callSite,
            this.argForms,
        );
    }
    /** Add a new traceback entry */
    addTraceback(
        name: Identifier | undefined,
        location: Span,
        kind: StackEntryKind,
    ): Context {
        return this.setTraceback(tbAdd(name, location, kind, this.traceback));
    }
    /**
     * Enter a function call: the `call` form's own control-flow frame, if it is
     * on top, is replaced by the function's frame at the call site, so a call
     * is one frame named for the callee rather than two.
     */
    withFunctionFrame(
        name: Identifier | undefined,
        location: Span,
        kind: StackEntryKind = StackEntryKind.FUNCTION,
    ): Context {
        const top = this.traceback?.value;
        const base =
            top?.leaf &&
            top.kind === StackEntryKind.CONTROL_FLOW &&
            top.name === "call"
                ? this.setTraceback(this.traceback!.next)
                : this;
        return base.addTraceback(name, location, kind);
    }
    setTraceback(tb: LinkedList<StackTreeNode>) {
        if (tb === this.traceback) return this;
        return new Context(
            this.task,
            this.env,
            tb,
            this.handlers,
            this.callSite,
            this.argForms,
        );
    }
    /** Record where the call being made was written */
    withCallSite(callSite: Span): Context {
        if (callSite === this.callSite) return this;
        return new Context(
            this.task,
            this.env,
            this.traceback,
            this.handlers,
            callSite,
            this.argForms,
        );
    }
    /** Record the argument forms the call being made was bound from */
    withArgForms(argForms: ArgForms | null): Context {
        if (argForms === this.argForms) return this;
        return new Context(
            this.task,
            this.env,
            this.traceback,
            this.handlers,
            this.callSite,
            argForms,
        );
    }
    /** Install a new error handler */
    addHandler(handler: TryCatchHandler): Context {
        return this.setHandlers(LinkedList_push(this.handlers, handler));
    }
    /** Replace the error handlers */
    setHandlers(handlers: LinkedList<TryCatchHandler>): Context {
        if (handlers === this.handlers) return this;
        return new Context(
            this.task,
            this.env,
            this.traceback,
            handlers,
            this.callSite,
            this.argForms,
        );
    }
}

import { LinkedList_push, type LinkedList } from "@r47onfire/game-math";
import type { Span } from "@r47onfire/nebula";
import { StackEntryKind, type StackTreeNode, tbAdd } from "../errors/compress";
import type { Identifier } from "../utils";
import type { Env } from "./env";
import type { TryCatchHandler } from "./trycatch";
import type { Task } from "./vm";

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
        );
    }
    /** Add a new traceback entry */
    addTraceback(
        name: Identifier | undefined,
        location: Span,
        kind: StackEntryKind,
    ): Context {
        return new Context(
            this.task,
            this.env,
            tbAdd(name, location, kind, this.traceback),
            this.handlers,
            this.callSite,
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
        );
    }
    /** Install a new error handler */
    addHandler(handler: TryCatchHandler): Context {
        return new Context(
            this.task,
            this.env,
            this.traceback,
            LinkedList_push(this.handlers, handler),
            this.callSite,
        );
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
        );
    }
}

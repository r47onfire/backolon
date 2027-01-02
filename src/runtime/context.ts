import { LinkedList_push, type LinkedList } from "@r47onfire/game-math";
import { CSTNode, Span } from "@r47onfire/nebula";
import { freeze } from "lib0/object";
import { BTypeError } from "../errors";
import { StackEntryKind, tbAdd, type StackTreeNode } from "../errors/compress";
import { Builtin, CST_ENV_SIG, NO_ARGS_SIG } from "../obj/builtin_function";
import { TailCall } from "../obj/wrapper";
import { prototypeDefaults, type Identifier } from "../utils";
import type { Env } from "./env";
import { handleError, type TryCatchHandler } from "./trycatch";
import type { Task, TaskGen } from "./vm";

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
 * Evaluation under a grammar owner other than the current module's ordinary
 * dispatch (an isolated `core:grammar` Grammar, or a module grammar extension
 * threading its own state through ctx.eval): the owner whose `grammar` record
 * forms dispatch through -- read live, so patching the grammar mid-evaluation
 * takes effect -- and the environment value run handlers see as `ctx.env`. Null
 * is ordinary Backolon mode, dispatching through the current module's grammar
 * with the lexical environment as `ctx.env`. Entering a Backolon lambda or
 * block clears the mode -- their bodies are Backolon forms -- and evaluating a
 * form of the other grammar (Grammar.eval, or a run handler's ctx.eval) sets it
 * again, so the two modes nest.
 */
export interface GrammarMode {
    readonly owner: {
        readonly grammar: Readonly<
            Record<string, { readonly run?: unknown } | undefined>
        >;
    };
    readonly env: any;
}

/**
 * The {@link Task} being run, the {@link Env} it runs in, the traceback
 * accumulated so far, and the error handlers in force.
 *
 * A context is immutable -- it is frozen on creation, and the operations that
 * conceptually extend it ({@link Context.setScope},
 * {@link Context.addTraceback}, {@link Context.addHandler}) return a new context
 * and leave the original alone. A context is therefore only ever extended at
 * the points where its contents actually change -- a new environment, a new
 * stack entry, a new handler -- and a context captured at one point of the
 * evaluation describes that point forever.
 */
export class Context {
    constructor(
        readonly task: Task,
        /** The lexical Backolon environment forms evaluate in. */
        readonly scope: Env,
        readonly traceback: LinkedList<StackTreeNode>,
        readonly handlers: LinkedList<TryCatchHandler>,
        /** Where the call currently being made was written, if known. */
        readonly callSite: Span | null = null,
        /**
         * The argument forms the current call's parameters were bound from (see
         * doargs). Null for a computed call.
         */
        readonly argForms: ArgForms | null = null,
        /** The grammar mode forms evaluate in; see {@link GrammarMode}. */
        readonly mode: GrammarMode | null = null,
    ) {
        freeze(this);
    }
    /**
     * The environment value run handlers see: an isolated grammar's
     * Grammar.eval env, or the lexical environment in Backolon mode.
     */
    get env(): any {
        return this.mode ? this.mode.env : this.scope;
    }
    /** The grammar owner dispatching forms: an isolated Grammar, or the module. */
    get grammar(): GrammarMode["owner"] | null {
        return this.mode?.owner ?? this.module;
    }
    /** The dispatching grammar's live rule record. */
    get rules() {
        return this.grammar?.grammar;
    }
    /** The module the evaluated code lexically belongs to, if any. */
    get module(): GrammarMode["owner"] | null {
        return this.scope.get("__module__") ?? null;
    }
    declare eval: Builtin<any, any>;
    declare tail_eval: Builtin<any, any>;
    declare __repr__: Builtin<any, any>;
    /** Change the lexical environment */
    setScope(scope: Env): Context {
        if (scope === this.scope) return this;
        return new Context(
            this.task,
            scope,
            this.traceback,
            this.handlers,
            this.callSite,
            this.argForms,
            this.mode,
        );
    }
    /** Change the grammar mode forms evaluate in */
    setMode(mode: GrammarMode | null): Context {
        if (mode === this.mode) return this;
        return new Context(
            this.task,
            this.scope,
            this.traceback,
            this.handlers,
            this.callSite,
            this.argForms,
            mode,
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
            this.scope,
            tb,
            this.handlers,
            this.callSite,
            this.argForms,
            this.mode,
        );
    }
    /** Record where the call being made was written */
    withCallSite(callSite: Span): Context {
        if (callSite === this.callSite) return this;
        return new Context(
            this.task,
            this.scope,
            this.traceback,
            this.handlers,
            callSite,
            this.argForms,
            this.mode,
        );
    }
    /** Record the argument forms the call being made was bound from */
    withArgForms(argForms: ArgForms | null): Context {
        if (argForms === this.argForms) return this;
        return new Context(
            this.task,
            this.scope,
            this.traceback,
            this.handlers,
            this.callSite,
            argForms,
            this.mode,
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
            this.scope,
            this.traceback,
            handlers,
            this.callSite,
            this.argForms,
            this.mode,
        );
    }
    static {
        /**
         * Script-facing methods on Context itself: a grammar rule's run handler
         * receives the dispatch Context as its second argument, `fn(node,
         * ctx)`, module grammar and isolated alike (one-argument handlers are
         * called as before). ctx.env is the evaluation's environment
         * (Grammar.eval's env, or the lexical environment in Backolon mode),
         * ctx.grammar/ctx.rules the dispatching grammar, ctx.module/ctx.scope
         * the lexical module/environment, and ctx.eval/ctx.tail_eval evaluate a
         * child node in this grammar and environment -- how a handler, itself
         * Backolon code, jumps back into its grammar. The context is a snapshot
         * of the dispatch point; evaluating through a stored one later still
         * uses its grammar, environment, and scope, under the later call's
         * handlers and traceback.
         */
        prototypeDefaults(this, {
            eval: new Builtin(
                function* (
                    this: Context,
                    ctx: Context,
                    cst: any,
                    env: any,
                ): TaskGen<any> {
                    if (!(cst instanceof CSTNode))
                        return yield* handleError(
                            ctx,
                            new BTypeError("backolon.eval.not_a_cst_node", [
                                cst,
                            ]),
                        );
                    return yield* ctx.task.eval(
                        cst,
                        evalCtx(this, ctx, env),
                        [],
                    );
                },
                CST_ENV_SIG,
                `Evaluate a child node in this context's grammar and environment. The optional env replaces the environment for that evaluation (and the handlers it reaches), for threading new state.
.func eval(cst, env)
..param {CSTNode} cst - the tree to evaluate
..param {any} [env] - replacement environment value
..returns {any} the value the handlers produce`,
            ),
            tail_eval: new Builtin(
                function (this: Context, ctx: Context, cst: any, env: any) {
                    const childCtx = evalCtx(this, ctx, env);
                    return new TailCall(cst, childCtx.scope, childCtx);
                },
                CST_ENV_SIG,
                `Forward a child node for evaluation in this context's grammar and environment, in tail position: return it from a run handler and evaluation trampolines instead of nesting.
.func tail_eval(cst, env)
..param {CSTNode} cst - the tree to evaluate
..param {any} [env] - replacement environment value
..returns {any} a forwarding value; return it, do not inspect it`,
            ),
            __repr__: new Builtin(function* () {
                return "<context>";
            }, NO_ARGS_SIG),
        });
    }
}

/**
 * The context a ctx.eval child runs under: the call site's handlers and
 * traceback (so a try around ctx.eval catches the child's errors), the stored
 * context's scope and grammar mode.
 */
const evalCtx = (self: Context, callCtx: Context, env: any): Context =>
    callCtx
        .setScope(self.scope)
        .setMode(env === undefined ? self.mode : { owner: self.grammar!, env });

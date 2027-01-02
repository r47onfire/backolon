import {
    EventDispatcher,
    insertionSort,
    LinkedList_push,
} from "@r47onfire/game-math";
import { CSTNode } from "@r47onfire/nebula";
import {
    BaseBackolonError,
    BSyntaxError,
    BTypeError,
    KeyboardInterrupt,
    RuntimeError,
} from "../errors/classes";
import { StackEntryKind } from "../errors/compress";
import { type SourceMap } from "../errors/source";
import {
    Builtin,
    CST_ENV_SIG,
    NO_ARGS_SIG,
    SIGNATURE,
} from "../obj/builtin_function";
import { type Callable, type WrapperClass } from "../obj/protocol";
import { isWrapper, MacroWrapper, TailCall } from "../obj/wrapper";
import { prototypeDefaults } from "../utils";
import { BackolonAuditEvents } from "./audit";
import { callValue, resolveNativeCallable } from "./call";
import { Context } from "./context";
import { Env } from "./env";
import { recordFuzzCoverage } from "./fuzz-coverage";
import { Yielded } from "./generator";
import { Return } from "./lambda";
import { Importer } from "./modules/importer";
import { loadModuleText } from "./modules/loader";
import { currentModule, LazyBuiltinModule, Module } from "./modules/module";
import { detectedPlatform, type PlatformInfo } from "./platform";
import { ControlExtent, ControlToken, Signal } from "./signal";
import { createBuiltinsModule } from "./stdlib/core/builtins";
import { createGrammarModule } from "./stdlib/core/grammar";
import { createMathModule } from "./stdlib/core/math";
import { createOopModule } from "./stdlib/core/oop";
import { createRandomModule } from "./stdlib/core/random";
import { createSortModule } from "./stdlib/core/sort";
import { createSysModule } from "./stdlib/core/sys";
import { createTypesModule } from "./stdlib/core/types";
import { TaskEvents } from "./taskEvents";
import { handleError, upgradeError } from "./trycatch";

/**
 * A unit of Backolon evaluation: JS-yields promise parks for the task driver to
 * await, and Yielded wrappers for a generator consumer.
 */
export type TaskGen<T> = Generator<PromiseLike<any> | Yielded, T, any>;

/**
 * The Backolon VM, storing the module cache and handling task scheduling and
 * audit events.
 */
export abstract class BackolonVM extends EventDispatcher<
    BackolonAuditEvents,
    void
> {
    builtins: LazyBuiltinModule;
    /**
     * What the VM can say about its host (host, runtime, version, os,
     * architecture), detected from the Javascript environment. This exact
     * object is `core:sys`'s `platform`, so a host describing itself
     * differently -- a game console, a wasm sandbox -- patches the fields here
     * (in its constructor, after `super()`, or any time before scripts read
     * them) rather than replacing the object.
     */
    readonly platform: PlatformInfo = { ...detectedPlatform };
    /**
     * The Lisp-style trait set scripts test with `in`: by default the
     * implementation, host, runtime, os, and architecture, omitting whatever
     * the host does not report. This exact set is `core:sys`'s `features`,
     * live: a host adds its own traits by mutating the set
     * (`vm.features.add(...)`), at construction or later, and scripts see the
     * change. Do not replace the set; `core:sys` holds this one.
     */
    readonly features: Set<string> = new Set(
        [
            "backolon",
            this.platform.host,
            this.platform.runtime,
            this.platform.os,
            // SteamOS is Linux; scripts testing for either should match.
            ...(this.platform.os === "steamos" ? ["linux"] : []),
            this.platform.architecture,
        ].filter((name) => name !== "unknown"),
    );
    /**
     * The command-line arguments scripts read as `core:sys`'s `argv`: by
     * convention `argv[0]` is the program (the script file, or "-c"/"-e"/"-"
     * for code run directly) and the rest are its arguments. Empty unless the
     * host fills it -- the CLI does, from its own command line. This exact
     * array is `core:sys`'s `argv`, live, so push into it rather than replacing
     * it.
     */
    readonly argv: string[] = [];
    /**
     * Source texts for traceback snippets, by the href of the URL a span names:
     * every file this VM loads (the builtins included), -c/-e/stdin and REPL
     * cell texts, eval() strings, and g.parse() inputs are recorded here as
     * they are loaded or parsed. Keyed by href, not by URL object, because two
     * URL objects with the same href name the same source; recording a href
     * again replaces its text (a REPL cell re-run under the same URL). Entries
     * live as long as the VM does.
     */
    readonly sources: SourceMap = {};
    #anonymousSourceCount = 0;
    /** Record `text` as the source that spans naming `url` point into. */
    registerSource(url: URL, text: string): void {
        this.sources[url.href] = text;
    }
    /**
     * Record `text` under a fresh `prefix:N` URL and return it, for a source
     * with no file of its own (an eval() string, a g.parse() input): each call
     * gets a name no other text on this VM has, so spans from different texts
     * never collide in {@link sources}.
     */
    registerAnonymousSource(prefix: string, text: string): URL {
        let url: URL;
        do {
            url = new URL(`${prefix}:${this.#anonymousSourceCount++}`);
        } while (url.href in this.sources);
        this.registerSource(url, text);
        return url;
    }
    constructor(public importer: Importer) {
        super();
        this.builtins = createBuiltinsModule(this);
        createSysModule(this);
        createGrammarModule(this);
        createMathModule(this);
        createRandomModule(this);
        createSortModule(this);
        createOopModule(this);
        createTypesModule(this);
        // Force the builtins module to be loaded.
        const task = this.createTask("__builtins__", 0);
        task.gen = this.builtins.ensureLoaded(
            new Context(task, this.builtins, null, null),
        );
        task.step();
        while (!task.done) task.sync();
    }
    /**
     * Create a task on this VM. Every task the VM starts -- the builtins load
     * in this constructor, module loads, {@link startThread}, {@link addTaskRaw},
     * and the ad-hoc tasks behind {@link eval}, {@link call}, and {@link evalText}
     * -- is made through here, so a subclass can override it to return a
     * {@link Task} subclass whose `eval` inspects (or transforms, or rejects)
     * every value evaluation produces: the sandboxing hook. For example, a task
     * that looks at evaluations and refuses to hand back host objects.
     *
     * Beware: this is called from the BackolonVM constructor (to load the
     * builtins module), before a subclass's field initializers have run, so an
     * override must not rely on subclass instance state being initialized yet
     * -- initialize lazily (`this.count ??= 0`, with the field declared
     * `declare` so its definition does not wipe the lazily-recorded value
     * afterwards) or keep the state on the task.
     */
    createTask(id: string, priority: number): Task {
        return new Task(this, id, priority);
    }
    modules: Record<string, Module> = {};
    /** Script audit hooks, in registration order (see addAuditHook). */
    #auditHooks: Callable<any, any>[] = [];
    /** Whether script audit hooks are currently running (see {@link emit}). */
    #inAuditHook = false;
    /**
     * Register a script callable as an audit hook. It will be called
     * (synchronously) on every audit event. A hook that throws an error
     * prevents the operation that raised the event. Hooks are turned off while
     * a hook runs, to prevent infinite recursion.
     *
     * Registering a hook is itself auditable (the `add_audit_hook` event, which
     * is fired _before_ the new hook is added, again to prevent infinite
     * recursion).
     */
    addAuditHook(hook: Callable<any, any>): void {
        this.emit("add_audit_hook");
        this.#auditHooks.push(hook);
    }
    override emit(name: keyof BackolonAuditEvents, arg?: any): void {
        // keep things fast if nobody cares about audit events
        if (this.numListeners(name) === 0 && this.#auditHooks.length === 0)
            return;
        super.emit(name, arg);
        if (this.#inAuditHook) return;
        this.#inAuditHook = true;
        try {
            for (const hook of this.#auditHooks)
                this.call(hook, undefined, [name, arg], this.builtins);
        } finally {
            this.#inAuditHook = false;
        }
    }
    getModule(resolved: URL) {
        return this.modules[resolved.href];
    }
    /** Register a module in the cache under its id, and return it. */
    cacheModule<T extends Module>(mod: T): T {
        return (this.modules[mod.id.href] = mod);
    }
    createAndCacheModule(name: URL, parent: Module | null, baseURL?: URL) {
        return this.cacheModule(
            new Module([this.builtins], name, parent, baseURL),
        );
    }
    #anonymousCount = 0;
    /**
     * Creates a fresh module that belongs to no file and is registered nowhere,
     * used for code run directly, with no module of its own (a form handed to
     * {@link call}, a REPL line, a /command, etc).
     */
    anonymousModule(): Module {
        return new Module(
            [this.builtins],
            new URL(`anon:${this.#anonymousCount++}`),
            null,
        );
    }
    /** List of tasks, sorted by priority. */
    #tasks: Task[] = [];
    addTaskRaw(
        id: string,
        priority: number,
        form: CSTNode<any>,
        env: Env,
        exclusive = false,
        module?: Module,
    ): Task {
        if (exclusive) {
            const t2 = this.#tasks.find((t) => t.id === id);
            if (t2) return t2;
        }
        const t = this.createTask(id, priority);
        t.gen = t.eval(
            form,
            new Context(t, this.#scopedEnv(env, module), null, null),
            [],
        );
        this.#tasks.push(t);
        insertionSort(this.#tasks, (t1, t2) => t2.priority - t1.priority);
        return t;
    }
    /**
     * Start a thread running the module at `url` as a main module, and return
     * the thread. The module is imported as a main module and its body runs on
     * the new thread; the thread's result is the module.
     *
     * If `source` is given, it is the module's source text, used instead of
     * fetching the file at `url` -- for a REPL or a /command, where the code
     * has no file behind it but still needs a URL to be a module at.
     */
    startThread(url: URL, source?: string): Task {
        const task = this.createTask(url.href, 0);
        task.gen = this.#mainTask(task, url, source);
        this.#tasks.push(task);
        insertionSort(this.#tasks, (t1, t2) => t2.priority - t1.priority);
        return task;
    }
    /** The generator a {@link startThread} thread runs to load its module. */
    *#mainTask(
        task: Task,
        url: URL,
        source: string | undefined,
    ): TaskGen<Module> {
        if (source !== undefined) {
            const m = this.createAndCacheModule(url, null);
            m.reserve("__main__", true);
            yield* loadModuleText(
                new Context(task, new Env(), null, null),
                m,
                url,
                source,
            );
            return m;
        }
        return yield* this.importer.loadModule(
            new Context(task, new Env(), null, null),
            null,
            url,
            true,
        );
    }
    /**
     * Evaluate a form to completion on an ad-hoc task and return its value,
     * synchronously. The evaluation must not yield a promise: if it does, it
     * has gone async, and this throws -- use {@link evalAsync} for evaluations
     * that may await host operations.
     *
     * The form runs in `module`'s scope when one is given; without one it runs
     * in the module `env` already belongs to, or in a fresh anonymous module
     * when it belongs to none (see {@link anonymousModule}).
     */
    eval(form: CSTNode<any>, env: Env, module?: Module): any {
        const task = this.#callTask(form, env, module);
        task.step();
        while (!task.done) {
            task.sync();
        }
        return task.result;
    }
    /**
     * Evaluate a form to completion on an ad-hoc task, awaiting each promise it
     * yields as it settles, and return a promise for its value. The module
     * scoping is the same as {@link eval}.
     */
    async evalAsync(
        form: CSTNode<any>,
        env: Env,
        module?: Module,
    ): Promise<any> {
        const task = this.#callTask(form, env, module);
        while (!task.done) {
            if (task.isRunnable()) task.step();
            else await task.awaiting;
        }
        return task.result;
    }
    /**
     * Call a callable with already-computed arguments on an ad-hoc task and
     * return its value, synchronously. The module scoping is the same as
     * {@link eval}.
     */
    call(
        f: Callable<any, any>,
        thisArg: any,
        args: any[],
        env: Env,
        module?: Module,
    ): any {
        const task = this.createTask("__call__", 0);
        const ctx = new Context(task, this.#scopedEnv(env, module), null, null);
        task.gen = (function* () {
            return yield* callValue(ctx, f, thisArg, args, true);
        })();
        task.step();
        while (!task.done) task.sync();
        return task.result;
    }
    /**
     * Call a callable with already-computed arguments on an ad-hoc task,
     * awaiting each promise it yields as it settles. The module scoping is the
     * same as {@link eval}.
     */
    async callAsync(
        f: Callable<any, any>,
        thisArg: any,
        args: any[],
        env: Env,
        module?: Module,
    ): Promise<any> {
        const task = this.createTask("__call__", 0);
        const ctx = new Context(task, this.#scopedEnv(env, module), null, null);
        task.gen = (function* () {
            return yield* callValue(ctx, f, thisArg, args, true);
        })();
        while (!task.done) {
            if (task.isRunnable()) task.step();
            else await task.awaiting;
        }
        return task.result;
    }
    /**
     * Evaluate source text in `module`'s environment, one statement at a time
     * (so a use() mid-text affects later statements, exactly as in a module
     * file), awaiting host promises as they settle. Returns the last
     * statement's value.
     */
    async evalText(
        module: Module,
        url: URL,
        text: string,
        shouldStop?: () => boolean,
    ): Promise<any> {
        // the parse memo is keyed by position in one text; a new cell is a
        // new text, so yesterday's memo would serve stale statements
        module.memo = {};
        const task = this.createTask(url.href, 0);
        // cooperative: the task yields to the host periodically, so a
        // `while true` cell cannot freeze the page, and shouldStop can
        // interrupt it with a KeyboardInterrupt at the next yield
        task.cooperative = true;
        task.gen = loadModuleText(
            new Context(task, new Env(), null, null),
            module,
            url,
            text,
        );
        while (!task.done) {
            if (shouldStop?.()) task.interrupt(new KeyboardInterrupt());
            if (task.isRunnable()) task.step();
            else await task.awaiting;
            // let the host breathe between slices
            await new Promise((resolve) => setTimeout(resolve, 0));
        }
        return task.result;
    }
    /** A throwaway task evaluating one form, for {@link eval}/{@link evalAsync}. */
    #callTask(form: CSTNode<any>, env: Env, module?: Module): Task {
        const task = this.createTask("__call__", 0);
        task.gen = task.eval(
            form,
            new Context(task, this.#scopedEnv(env, module), null, null),
            [],
        );
        return task;
    }
    /**
     * Merges the env and module together, making sure the result bottoms out
     * with a module.
     */
    #scopedEnv(env: Env, module?: Module): Env {
        const found = env.get("__module__") as Module | undefined;
        const mod = module ?? found ?? this.anonymousModule();
        return found === mod ? env : new Env([mod, env]);
    }
    /**
     * Step the highest-priority tasks that are not waiting on a promise. Does
     * not actually return any result for a task.
     *
     * @returns True if any work was done.
     */
    runAll(): boolean {
        let top: number | undefined = undefined,
            working = false;
        for (let i = 0; i < this.#tasks.length; i++) {
            const task = this.#tasks[i]!;
            if (task.done) {
                this.#tasks.splice(i--, 1);
                continue;
            }
            if (!task.isRunnable()) continue;
            if (top === undefined) top = task.priority;
            else if (task.priority < top) break;
            try {
                working = true;
                task.step();
            } catch {
                // already reported through the task's `error` event
            }
        }
        return working;
    }
    /**
     * Calls `await new Promise(r => setImmediate(r))` at least twice, in order
     * to force recently-resolved promises to run their handlers and start up a
     * suspended task.
     */
    async waitForAll(): Promise<void> {
        // Force at least 2 loops so that fast promises can
        // flush in between loops
        for (let i = 0; i < 2; i++) {
            await new Promise((r) => setImmediate(r));
            if (this.runAll()) i = 0;
        }
    }

    /** Called whenever the builtin function "print" is called. */
    abstract printhook(
        ctx: Context,
        items: unknown[],
        stream?: unknown,
    ): TaskGen<void>;
    /**
     * Called whenever the builtin function "input" is called. Returns null on
     * EOF.
     */
    abstract inputhook(
        ctx: Context,
        prompt?: unknown,
        stream?: unknown,
    ): TaskGen<string | null>;
}

/** Whether a run handler's signature accepts the context argument. */
const acceptsContext = (run: any, thisArg: any): boolean => {
    const resolved = resolveNativeCallable(run, thisArg);
    if ("error" in resolved) return true;
    const sig = resolved.native[SIGNATURE];
    return sig.posRest !== undefined || sig.head.length + sig.tail.length >= 2;
};

const enum ResumeStatus {
    NOT_WAITING,
    SUCCESS_VALUE,
    ERROR_VALUE,
}

export class Task extends EventDispatcher<TaskEvents> {
    gen!: TaskGen<any>;
    constructor(
        readonly vm: BackolonVM,
        readonly id: string,
        readonly priority: number,
    ) {
        super();
    }
    /** Whether the task's generator has returned or thrown. */
    declare done: boolean;
    /**
     * Cooperative tasks yield a resolved promise every few thousand evals, so
     * the host driving them (the REPL) stays responsive and can interrupt a
     * runaway loop. Off by default: synchronous drivers treat any yield as an
     * async error.
     */
    declare cooperative: boolean;
    #evalsSinceYield = 0;
    /** The task's return value, once it has finished. */
    declare result: any;
    /**
     * The settlement of the promise the task last yielded, waiting to be
     * delivered into the generator at its next step: a fulfillment becomes the
     * yield expression's value, a rejection is thrown in at the yield point.
     * Boxed either way, so a promise that settles with `undefined` still counts
     * as settled.
     */
    #resumeValue: any;
    #resumeStatus = ResumeStatus.NOT_WAITING;
    /**
     * Resolves once the promise the task is currently parked on has settled;
     * `undefined` while the task is not parked (which only occurs if you're
     * driving the task manually).
     */
    declare awaiting: Promise<void> | undefined;
    static {
        prototypeDefaults(this, {
            done: false,
            cooperative: false,
            result: undefined,
            awaiting: undefined,
        });
    }
    /** Whether the task can be stepped right now: not finished, not parked. */
    isRunnable(): boolean {
        return !this.done && this.awaiting === undefined;
    }
    /**
     * Advance the task by one step: resume its generator, delivering the
     * settlement of the promise it last yielded, and run it until it yields its
     * next promise or finishes. Finishing records {@link result} and emits the
     * task's `finish` event with the return value; an error escaping the
     * generator emits `error` and is rethrown. Does nothing if the task is done
     * or still parked on a promise.
     */
    step(): void {
        if (!this.isRunnable()) return;
        const value = this.#resumeValue;
        const status = this.#resumeStatus;
        this.#resumeValue = undefined;
        this.#resumeStatus = ResumeStatus.NOT_WAITING;
        let outcome: IteratorResult<PromiseLike<any> | Yielded, any>;
        try {
            outcome =
                status === ResumeStatus.ERROR_VALUE
                    ? this.gen.throw(value)
                    : this.gen.next(value);
        } catch (e) {
            this.done = true;
            // A control signal that escaped every extent that could catch
            // it (a stored `return` called while its generator is parked)
            // surfaces as a runtime error, not a raw Javascript stack.
            const error = e instanceof Signal ? (e.staleError() ?? e) : e;
            this.emit("error", error as BaseBackolonError);
            throw error;
        }
        if (outcome.done) {
            this.done = true;
            this.result = outcome.value;
            this.emit("finish", outcome.value);
        } else if (outcome.value instanceof Yielded) {
            // Oops!! yield outside of a generator!
            this.interrupt(
                new RuntimeError("backolon.eval.yield_outside_generator"),
            );
            this.step();
        } else {
            this.#park(outcome.value);
        }
    }
    /** Throw `error` into the generator at its next step. */
    interrupt(error: unknown) {
        if (this.done) return;
        this.#resumeStatus = ResumeStatus.ERROR_VALUE;
        this.#resumeValue = error;
    }
    /**
     * Throw an error _into_ the generator, if the generator is supposed to be
     * sync and yielded instead.
     */
    sync() {
        this.interrupt(new RuntimeError("backolon.eval.async"));
        this.step();
    }
    /** Park the task on a yielded promise until it settles. */
    #park(promise: PromiseLike<any>): void {
        this.awaiting = Promise.resolve(promise).then(
            (value) => {
                this.#resumeValue = value;
                this.#resumeStatus = ResumeStatus.SUCCESS_VALUE;
                this.awaiting = undefined;
            },
            (error) => {
                this.#resumeValue = error;
                this.#resumeStatus = ResumeStatus.ERROR_VALUE;
                this.awaiting = undefined;
            },
        );
    }
    /**
     * Evaluate a form: call its grammar entry's run handler through
     * {@link callValue}, then unwrap the result on the way out. A value
     * carrying an `__unwrap__` method is a wrapper; unless it is an instance of
     * one of the wrapper classes the caller is prepared to receive, it is
     * replaced by its unwrapped value.
     *
     * A handler may instead return a {@link TailCall}: a form that merely
     * forwards another form's value (a parenthesized form, a sequence's last
     * form), or a lambda invocation forwarding its body. The tail call is
     * handled inline here -- evaluation restarts on the wrapped form -- so a
     * chain of them (a tail-recursive call, say) runs in a loop instead of
     * nesting an eval per link.
     *
     * A lambda invocation's TailCall carries its return token, and this loop
     * collects the tokens of every invocation it trampolines: a `return` for
     * any of them ends the whole trampoline with the returned value, which is
     * exactly the value of the outermost of those calls. A return for an
     * invocation this loop did not trampoline (an outer function's, reached
     * through a nested evaluation) propagates, running whatever
     * `finally`/`with` cleanup lies between.
     *
     * Whitelisting follows the lambda boundary: a forwarding form keeps this
     * call's whitelist, so a wrapper the inner form produces reaches the
     * original caller, but a lambda body is evaluated whitelisting only
     * MacroWrapper (a body result that is a reference or a let is read, not
     * handed to whoever called the function). A MacroWrapper the body produces
     * is then subject to the original whitelist again, expanding in the
     * original caller's environment.
     */
    *eval(
        form: CSTNode<any>,
        ctx: Context,
        wrappers: readonly WrapperClass[],
    ): TaskGen<any> {
        // A handler that destructures a degenerate form (error recovery
        // can leave children missing) must not hand eval an undefined
        // form to panic on: that is a type error at the eval site, and
        // a handler may resume with a real form.
        while (!(form instanceof CSTNode))
            form = yield* handleError(
                ctx,
                new BTypeError("backolon.eval.not_a_cst_node", [form]),
            );
        if (this.cooperative && ++this.#evalsSinceYield >= 5000) {
            this.#evalsSinceYield = 0;
            yield Promise.resolve();
        }
        let currentCtx = ctx;
        let currentForm = form;
        let currentWrappers = wrappers;
        // Weak, so a recursion where the return function handles are not stored
        // don't build up in here and OOM.
        let returnTokens = new WeakSet<ControlToken>();
        let extent = new ControlExtent();
        const endExtent = () => {
            extent.alive = false;
            extent = new ControlExtent();
            returnTokens = new WeakSet();
        };
        let lambdaCallerCtx: Context | undefined;
        let tailIterations = 0;
        let tailFunctionName: string | undefined;
        let tailBaseTraceback: Context["traceback"] | undefined;
        const collectedReturn = (e: unknown) =>
            e instanceof Return && returnTokens.has(e.tag as ControlToken)
                ? { value: e.value }
                : undefined;
        formLoop: for (;;) {
            // Fuzzer build only (see fuzz-coverage.ts); the define is
            // unset in every other build, so this never runs there.
            if (
                typeof BACKOLON_FUZZ_COVERAGE !== "undefined" &&
                BACKOLON_FUZZ_COVERAGE
            )
                recordFuzzCoverage(currentForm);
            let x: any;
            try {
                const mode = currentCtx.mode;
                const owner = mode?.owner ?? currentModule(currentCtx)!;
                const rule = owner.grammar[currentForm.type];
                if (!rule || !rule.run) {
                    currentForm = yield* handleError(
                        currentCtx.addTraceback(
                            currentForm.type ?? undefined,
                            currentForm.span,
                            StackEntryKind.CONTROL_FLOW,
                        ),
                        // a BAD node is error recovery's mark for text
                        // that did not parse: a syntax error, highlighted
                        // by the traceback frame's span
                        !rule && currentForm.type === "BAD"
                            ? currentForm.errorExpected?.op === "die"
                                ? new BSyntaxError("backolon.syntax.fatal", [
                                      (currentForm.errorExpected as any)
                                          .message,
                                      currentForm,
                                  ])
                                : new BSyntaxError("backolon.syntax.unparsed", [
                                      currentForm,
                                  ])
                            : new BTypeError(
                                  !rule
                                      ? "backolon.eval.unknown_cst_type"
                                      : "backolon.eval.cst_type_not_runnable",
                                  [currentForm],
                              ),
                    );
                    // A handler may resume with a replacement form to
                    // evaluate, or with a plain value, which is then
                    // this form's value.
                    if (!(currentForm instanceof CSTNode)) return currentForm;
                    continue;
                }
                const dispatchCtx = currentCtx.addTraceback(
                    currentForm.type ?? undefined,
                    currentForm.span,
                    StackEntryKind.CONTROL_FLOW,
                );
                x = yield* callValue(
                    dispatchCtx,
                    rule.run as any,
                    rule,
                    // handlers that accept it also receive the dispatch
                    // context itself, module grammar and isolated alike;
                    // one-argument handlers are called as before
                    acceptsContext(rule.run, rule)
                        ? [currentForm, dispatchCtx]
                        : [currentForm],
                    true,
                    // the handler's result forwards to this loop, tail
                    // calls included
                    true,
                );
            } catch (e) {
                const returned = collectedReturn(e);
                // Either way the invocations this loop trampolined are
                // over: a collected return ends them, and anything else
                // unwinds through them.
                endExtent();
                if (!returned) {
                    const error = upgradeError(e);
                    // the innermost eval frame to see the error knows the
                    // traceback it was raised with; outer frames must not
                    // overwrite it
                    if (error instanceof BaseBackolonError)
                        error.traceback ??= currentCtx.traceback;
                    if (error instanceof Signal)
                        error.traceback ??= currentCtx.traceback;
                    throw error;
                }
                x = returned.value;
            }
            for (;;) {
                try {
                    if (x instanceof TailCall) {
                        // A forwarding form that destructured a
                        // degenerate node can tail-call undefined by mistake;
                        // throw an error now.
                        if (!(x.form instanceof CSTNode))
                            throw new BTypeError(
                                "backolon.eval.not_a_cst_node",
                                [x.form],
                            );
                        if (x.returnToken !== undefined) {
                            this.vm.emit("tail_call_check", ++tailIterations);
                            x.returnToken.extent = extent;
                            returnTokens.add(x.returnToken);
                            lambdaCallerCtx ??= currentCtx;
                            if (x.ctx?.traceback) {
                                tailBaseTraceback ??= x.ctx.traceback.next;
                                currentCtx = currentCtx.setTraceback(
                                    LinkedList_push(
                                        tailBaseTraceback,
                                        x.ctx.traceback.value,
                                    ),
                                );
                            }
                            currentWrappers = [MacroWrapper];
                            const frame = x.ctx?.traceback?.value;
                            tailFunctionName =
                                frame?.leaf && frame.name !== undefined
                                    ? String(frame.name)
                                    : undefined;
                        } else if (x.ctx) {
                            currentCtx = currentCtx.setTraceback(
                                x.ctx.traceback,
                            );
                        } else {
                            currentCtx = currentCtx.addTraceback(
                                currentForm.type ?? undefined,
                                currentForm.span,
                                StackEntryKind.CONTROL_FLOW,
                            );
                        }
                        // the forwarded form evaluates in the mode its
                        // TailCall was made in: a lambda body is Backolon
                        // mode, a ctx.tail_eval form is that grammar's
                        if (x.ctx) currentCtx = currentCtx.setMode(x.ctx.mode);
                        currentForm = x.form;
                        currentCtx = currentCtx.setScope(x.env);
                        continue formLoop;
                    }
                    // Not a tail call: every invocation this loop
                    // trampolined has finished, so their stored `return`
                    // functions are stale from here on (a macro expansion
                    // below is caller code, not function body).
                    endExtent();
                    if (x instanceof MacroWrapper) x.name ??= tailFunctionName;
                    if (isWrapper(x)) {
                        // the wrapper carries its producing form's context
                        // to frame errors at where the wrapper was made
                        currentCtx = x.ctx
                            ? currentCtx.setTraceback(x.ctx.traceback)
                            : currentCtx.addTraceback(
                                  currentForm.type ?? undefined,
                                  currentForm.span,
                                  StackEntryKind.CONTROL_FLOW,
                              );
                        if (!currentWrappers.some((cls) => x instanceof cls)) {
                            x = yield* callValue(
                                currentCtx,
                                x.__unwrap__,
                                x,
                                [],
                                true,
                            );
                            continue;
                        }
                        if (
                            x instanceof MacroWrapper &&
                            !wrappers.some((cls) => x instanceof cls)
                        ) {
                            // Produced by a lambda body this loop
                            // trampolined: expand it where the outermost
                            // of those calls was written, under the
                            // original whitelist.
                            currentCtx = lambdaCallerCtx ?? currentCtx;
                            currentWrappers = wrappers;
                            x = yield* callValue(
                                currentCtx,
                                x.__unwrap__,
                                x,
                                [],
                                true,
                            );
                            continue;
                        }
                    }
                    return x;
                } catch (e) {
                    const returned = collectedReturn(e);
                    endExtent();
                    if (!returned) {
                        const error = upgradeError(e);
                        if (error instanceof BaseBackolonError)
                            error.traceback ??= currentCtx.traceback;
                        if (error instanceof Signal)
                            error.traceback ??= currentCtx.traceback;
                        throw error;
                    }
                    x = returned.value;
                }
            }
        }
    }
}

# Classes

## runtime

### `Block`
Wraps one or more unevaluated forms as a block: a callable that evaluates
them in order, in the environment they were written in, and returns the last
one's value.
*extends `NativelyCallable<typeof BLOCK_SIG, any>`*
```ts
constructor(forms: CSTNode<any>[], env: Env, doc?: string): Block
```
**Properties:**
- `forms: CSTNode<any>[]`
- `env: Env`
- `__str__: Builtin<Signature<[], never, [], never>, string>`
- `name: string` (optional)
- `__doc__: string | undefined`
- `[SIGNATURE]: Signature`
**Methods:**
- `run(ctx: Context, _: any, __namedParameters: [any[]]): TaskGen<any>`
- `toString(): string` — Returns a string representation of an object.
- `__invoke(args: any[]): any` — Called when the object is invoked as a function (i.e. `this(...)`)
- `__construct(args: any[]): any` — Called when the object is invoked as a class constructor (i.e. `new
this(...)`)

### `Context`
The Task being run, the Env it runs in, the traceback
accumulated so far, and the error handlers in force.

A context is immutable -- it is frozen on creation, and the operations that
conceptually extend it (Context.setEnv, Context.addTraceback,
Context.addHandler) return a new context and leave the original alone.
A context is therefore only ever extended at the points where its contents
actually change -- a new environment, a new stack entry, a new handler -- and
a context captured at one point of the evaluation describes that point
forever.
```ts
constructor(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, callSite: Span | null): Context
```
**Properties:**
- `task: Task`
- `env: Env`
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
- `callSite: Span | null` — Where the call currently being made was written, if known.
**Methods:**
- `setEnv(env: Env): Context` — Change the execution environment
- `addTraceback(name: Identifier | undefined, location: Span, kind: StackEntryKind): Context` — Add a new traceback entry
- `setTraceback(tb: LinkedList<StackTreeNode>): Context`
- `withCallSite(callSite: Span): Context` — Record where the call being made was written
- `addHandler(handler: TryCatchHandler): Context` — Install a new error handler
- `setHandlers(handlers: LinkedList<TryCatchHandler>): Context` — Replace the error handlers

### `Env`
Key-value store for managing an environment, with inheritance from parent
environments.
*implements `Subscriptable`, `Container`*
```ts
constructor(parents: readonly Env[], bindings: Map<Identifier, any>): Env
```
**Properties:**
- `constants: Set<Identifier>` — Names defined as constants in this scope; set refuses to change
them
- `unshadowables: Set<Identifier>` — Names defined as unshadowable in this scope; addG refuses to
shadow them
- `watchers: Map<Identifier, RemovableSet<Callable<Signature<[], never, [], never>, void>>>` — Handler blocks registered with watch, by variable name. The
handlers run (in the environment where the variable lives) whenever the
variable is assigned.
- `__getattr__: Builtin<Signature<["arg"], never, [], never>, any>` — Member access on an environment looks up the bindings, following
inheritance.
- `__setattr__: Builtin<Signature<["a", "b"], never, [], never>, any>`
- `__getitem__: Builtin<Signature<["arg"], never, [], never>, any>`
- `__setitem__: Builtin<Signature<["a", "b"], never, [], never>, any>`
- `__delattr__: Builtin<Signature<["arg"], never, [], never>, void>`
- `__delitem__: Builtin<Signature<["arg"], never, [], never>, void>`
- `__contains__: Builtin<Signature<["arg"], never, [], never>, boolean>`
- `parents: readonly Env[]` — Parent environments searched after this one, in order
- `bindings: Map<Identifier, any>` — The bindings defined directly in this scope
**Methods:**
- `find(name: Identifier): Env | undefined` — Returns the Env in which the given variable is defined.
- `watch(name: Identifier, handler: Callable<Signature<[], never, [], never>, void>): () => void` — Registers a handler block to be run whenever the named variable is
assigned in this environment (reactive `always`-style watchers). Returns
a handle that removes the watcher when called.
- `get(name: Identifier): [value: any, exists: boolean]` — Look up the value, and return its value and whether it exists or not
- `addG(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any>, any, any>` — Defines the value in this scope. Note: bailing on trying to redefine a
constant is not checked here. Only unshadowables is checked
here.
- `add(name: Identifier, value: any): void` — Like addG, but doesn't do any error checking at all.
- `constG(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any>, void, any>` — Defines the constant in this scope (always succeeds). Note: bailing on
trying to reassign a constant is not checked here.
- `const(name: Identifier, value: any): void` — Like constG, but doesn't do any error checking at all.
- `reserveG(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any>, void, any>` — Defines the constant in this scope that can't be shadowed (always
succeeds). Note: Note: bailing on trying to reassign a constant is not
checked here.
- `reserve(name: Identifier, value: any): void` — Like reserveG, but doesn't do any error checking at all.
- `set(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any>, any, any>` — Finds the scope in which this value is defined, and sets it there. If
there are watchers defined for the value, it runs those too.
- `delete(name: Identifier, ctx: Context): Generator<PromiseLike<any>, any, any>` — Removes the named binding from the scope that defines it. Constants
(including unshadowables) cannot be removed.

### `Lambda`
A Backolon function implemented as a body form and the signature its `fn`
declared, closed over the environment it was defined in.

A Lambda is a NativelyCallable, so `typeof lambda === "function"`.
*extends `NativelyCallable<Signature, any>`*
*implements `Nameable`*
```ts
constructor(body: CSTNode<any>, closureEnv: Env, vm: BackolonVM, signature: Signature, doc?: string): Lambda
```
**Properties:**
- `__name__: string | undefined`
- `body: CSTNode<any>` — The form the lambda evaluates per invocation.
- `closureEnv: Env` — The environment the lambda was defined in.
- `vm: BackolonVM` — The VM the lambda was defined on; enables Javascript-&gt;Backolon
calling.
- `__set_name__: Builtin<Signature<["arg"], never, [], never>, void>`
- `name: string` (optional)
- `__doc__: string | undefined`
- `[SIGNATURE]: Signature`
**Methods:**
- `internal(): this`
- `run(ctx: Context, thisArg: any, realArgs: any[]): TaskGen<any>`
- `__invoke(args: any[]): any` — Javascript calling into Backolon: run the invocation to completion.
- `__construct(args: any[]): any` — Called when the object is invoked as a class constructor (i.e. `new
this(...)`)

### `BackolonVM`
The Backolon VM, storing the module cache and handling task scheduling and
audit events.
*extends `EventDispatcher<BackolonAuditEvents, void>`*
```ts
constructor(importer: Importer): BackolonVM
```
**Properties:**
- `builtins: Module`
- `importer: Importer`
- `modules: Record<string, Module>`
**Methods:**
- `addAuditHook(hook: Callable<any, any>): void` — Register a script callable as an audit hook. It will be called
(synchronously) on every audit event. A hook that throws an error
prevents the operation that raised the event. Hooks are turned off while
a hook runs, to prevent infinite recursion.

Registering a hook is itself auditable (the `add_audit_hook` event, which
is fired _before_ the new hook is added, again to prevent infinite
recursion).
- `emit(name: keyof BackolonAuditEvents, arg?: any): void`
- `getModule(resolved: URL): Module | undefined`
- `createAndCacheModule(name: URL, parent: Module | null): Module`
- `anonymousModule(): Module` — Creates a fresh module that belongs to no file and is registered nowhere,
used for code run directly, with no module of its own (a form handed to
call, a REPL line, a /command, etc).
- `addTaskRaw(id: string, priority: number, form: CSTNode<any>, env: Env, exclusive: boolean, module?: Module): Task`
- `startThread(url: URL, source?: string): Task` — Start a thread running the module at `url` as a main module, and return
the thread. The module is imported as a main module and its body runs on
the new thread; the thread's result is the module.

If `source` is given, it is the module's source text, used instead of
fetching the file at `url` -- for a REPL or a /command, where the code
has no file behind it but still needs a URL to be a module at.
- `eval(form: CSTNode<any>, env: Env, module?: Module): any` — Evaluate a form to completion on an ad-hoc task and return its value,
synchronously. The evaluation must not yield a promise: if it does, it
has gone async, and this throws -- use evalAsync for evaluations
that may await host operations.

The form runs in `module`'s scope when one is given; without one it runs
in the module `env` already belongs to, or in a fresh anonymous module
when it belongs to none (see anonymousModule).
- `evalAsync(form: CSTNode<any>, env: Env, module?: Module): Promise<any>` — Evaluate a form to completion on an ad-hoc task, awaiting each promise it
yields as it settles, and return a promise for its value. The module
scoping is the same as eval.
- `call(f: Callable<any, any>, thisArg: any, args: any[], env: Env, module?: Module): any` — Call a callable with already-computed arguments on an ad-hoc task and
return its value, synchronously. The module scoping is the same as
eval.
- `evalText(module: Module, url: URL, text: string, shouldStop?: () => boolean): Promise<any>` — Evaluate source text in `module`'s environment, one statement at a time
(so a use() mid-text affects later statements, exactly as in a module
file), awaiting host promises as they settle. Returns the last
statement's value.
- `runAll(): boolean` — Step the highest-priority tasks that are not waiting on a promise. Does
not actually return any result for a task.
- `waitForAll(): Promise<void>` — Calls `await new Promise(r =&gt; setImmediate(r))` at least twice, in order
to force recently-resolved promises to run their handlers and start up a
suspended task.
- `printhook(ctx: Context, items: unknown[], stream?: unknown): TaskGen<void>` — Called whenever the builtin function "print" is called.
- `inputhook(ctx: Context, prompt?: unknown, stream?: unknown): TaskGen<string>` — Called whenever the builtin function "input" is called.
- `hostInfo(): { runtime: string; platform: string; arch: string }` — What the VM can say about the host it is running on: the Javascript
runtime, the operating system, and the CPU architecture, each a short
lowercase name in the manner of Python's `sys.platform`, or "unknown".
The `core:sys` module's platform information is taken from here. The
default derives what it can from the Javascript environment (a `process`
global, as under Bun or Node); an embedder on a host with no such global
(e.g. a browser) overrides this to describe its host.
- `on<N>(name: N, action: (arg: BackolonAuditEvents[N]) => void): EventSubscriptionController<void>`
- `onF<N>(name: N, filter: BackolonAuditEvents[N] extends [X, any] ? X | X[] : never, action: BackolonAuditEvents[N] extends [any, Y] ? EventCallback<Y> : never): EventSubscriptionController<void>`
- `onP<N>(name: N, predicate: BackolonAuditEvents[N] extends [X, any] ? (x: X) => boolean : never, action: BackolonAuditEvents[N] extends [any, Y] ? EventCallback<Y> : never): EventSubscriptionController<void>`
- `once<N>(name: N, action: (arg: BackolonAuditEvents[N]) => void): EventSubscriptionController<void>`
- `next<N>(name: N): Promise<BackolonAuditEvents[N]>`
- `off(name: keyof BackolonAuditEvents): void` — Removes all the handlers for a given event name
- `clear(): void` — Removes the handlers for every event
- `numListeners(name: keyof BackolonAuditEvents): number`

### `Task`
*extends `EventDispatcher<TaskEvents>`*
```ts
constructor(vm: BackolonVM, id: string, priority: number): Task
```
**Properties:**
- `gen: TaskGen<any>`
- `vm: BackolonVM`
- `id: string`
- `priority: number`
- `done: boolean` — Whether the task's generator has returned or thrown.
- `cooperative: boolean` — Cooperative tasks yield a resolved promise every few thousand evals, so
the host driving them (the REPL) stays responsive and can interrupt a
runaway loop. Off by default: synchronous drivers treat any yield as an
async error.
- `result: any` — The task's return value, once it has finished.
- `awaiting: Promise<void> | undefined` — Resolves once the promise the task is currently parked on has settled;
`undefined` while the task is not parked (which only occurs if you're
driving the task manually).
**Methods:**
- `isRunnable(): boolean` — Whether the task can be stepped right now: not finished, not parked.
- `step(): void` — Advance the task by one step: resume its generator, delivering the
settlement of the promise it last yielded, and run it until it yields its
next promise or finishes. Finishing records result and emits the
task's `finish` event with the return value; an error escaping the
generator emits `error` and is rethrown. Does nothing if the task is done
or still parked on a promise.
- `interrupt(error: unknown): void` — Throw `error` into the generator at its next step.
- `sync(): void` — Throw an error _into_ the generator, if the generator is supposed to be
sync and yielded instead.
- `eval(form: CSTNode<any>, ctx: Context, wrappers: readonly WrapperClass[]): TaskGen<any>` — Evaluate a form: call its grammar entry's run handler through
callValue, then unwrap the result on the way out. A value
carrying an `__unwrap__` method is a wrapper; unless it is an instance of
one of the wrapper classes the caller is prepared to receive, it is
replaced by its unwrapped value.

A handler may instead return a TailCall: a form that merely
forwards another form's value (a parenthesized form, a sequence's last
form). The tail call is handled inline here -- evaluation restarts on the
wrapped form, with this call's whitelist unchanged -- so a wrapper the
inner form produces reaches the original caller instead of being
unexpectedly unwrapped on the way through.
- `on<N>(name: N, action: (arg: TaskEvents[N]) => void): EventSubscriptionController<unknown>`
- `onF<N>(name: N, filter: TaskEvents[N] extends [X, any] ? X | X[] : never, action: TaskEvents[N] extends [any, Y] ? EventCallback<Y> : never): EventSubscriptionController<unknown>`
- `onP<N>(name: N, predicate: TaskEvents[N] extends [X, any] ? (x: X) => boolean : never, action: TaskEvents[N] extends [any, Y] ? EventCallback<Y> : never): EventSubscriptionController<unknown>`
- `once<N>(name: N, action: (arg: TaskEvents[N]) => void): EventSubscriptionController<unknown>`
- `next<N>(name: N): Promise<TaskEvents[N]>`
- `emit<N>(name: N & (TaskEvents[N] extends void ? N : never)): void`
- `off(name: keyof TaskEvents): void` — Removes all the handlers for a given event name
- `clear(): void` — Removes the handlers for every event
- `numListeners(name: keyof TaskEvents): number`

# Classes

## runtime

### `Block`
Wraps one or more unevaluated forms as a block: a callable that evaluates
them in order, in the environment they were written in, and returns the last
one's value.
*extends `NativelyCallable<typeof BLOCK_SIG, any>`*
```ts
constructor(forms: CSTNode<any>[], env: Env): Block
```
**Properties:**
- `forms: CSTNode<any>[]`
- `env: Env`
- `__str__: Builtin<Signature<[], never, [], never>, string>`
- `name: string` (optional)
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
constructor(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>): Context
```
**Properties:**
- `task: Task`
- `env: Env`
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
**Methods:**
- `setEnv(env: Env): Context` — Change the execution environment
- `addTraceback(name: Identifier | undefined, location: Span, kind: StackEntryKind): Context` — Add a new traceback entry
- `addHandler(handler: TryCatchHandler): Context` — Install a new error handler
- `setHandlers(handlers: LinkedList<TryCatchHandler>): Context` — Replace the error handlers

### `Env`
Key-value store for managing an environment, with inheritance from parent
environments.
```ts
constructor(parents: readonly Env[], bindings: Map<Identifier, any>): Env
```
**Properties:**
- `constants: Set<Identifier>` — Names defined as constants in this scope; set refuses to change
them
- `unshadowables: Set<Identifier>` — Names defined as unshadowable in this scope; add refuses to shadow
them
- `watchers: Map<Identifier, RemovableSet<Callable<Signature<[], never, [], never>, void>>>` — Handler blocks registered with watch, by variable name. The
handlers run (in the environment where the variable lives) whenever the
variable is assigned.
- `parents: readonly Env[]` — Parent environments searched after this one, in order
- `bindings: Map<Identifier, any>` — The bindings defined directly in this scope
**Methods:**
- `find(name: Identifier): Env | undefined` — Returns the Env in which the given variable is defined.
- `watch(name: Identifier, handler: Callable<Signature<[], never, [], never>, void>): () => void` — Registers a handler block to be run whenever the named variable is
assigned in this environment (reactive `always`-style watchers). Returns
a handle that removes the watcher when called.
- `get(name: Identifier): [value: any, exists: boolean]` — Look up the value, and return its value and whether it exists or not
- `add(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any>, any, any>` — Defines the value in this scope. Note: bailing on trying to redefine a
constant is not checked here. Only unshadowables is checked
here.
- `addFast(name: Identifier, value: any): void` — Like add, but doesn't do any error checking at all.
- `addConst(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any>, void, any>` — Defines the constant in this scope (always succeeds). Note: bailing on
trying to reassign a constant is not checked here.
- `addConstFast(name: Identifier, value: any): void` — Like addConst, but doesn't do any error checking at all.
- `addUnshadowableConst(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any>, void, any>` — Defines the constant in this scope that can't be shadowed (always
succeeds). Note: Note: bailing on trying to reassign a constant is not
checked here.
- `addUnshadowableFast(name: Identifier, value: any): void` — Like addUnshadowableConst, but doesn't do any error checking at
all.
- `set(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any>, any, any>` — Finds the scope in which this value is defined, and sets it there. If
there are watchers defined for the value, it runs those too.

### `Lambda`
A Backolon function implemented as a body form and the signature its `fn`
declared, closed over the environment it was defined in.

A Lambda is a NativelyCallable, so `typeof lambda === "function"`.
*extends `NativelyCallable<Signature, any>`*
```ts
constructor(body: CSTNode<any>, closureEnv: Env, vm: BackolonVM, signature: Signature): Lambda
```
**Properties:**
- `body: CSTNode<any>` — The form the lambda evaluates per invocation.
- `closureEnv: Env` — The environment the lambda was defined in.
- `vm: BackolonVM` — The VM the lambda was defined on; enables Javascript-&gt;Backolon
calling.
- `name: string` (optional)
- `[SIGNATURE]: Signature`
**Methods:**
- `run(ctx: Context, _: any, realArgs: any[]): TaskGen<any>`
- `__invoke(args: any[]): any` — Javascript calling into Backolon: run the invocation to completion.
- `__construct(args: any[]): any` — Called when the object is invoked as a class constructor (i.e. `new
this(...)`)

### `BackolonVM`
The Backolon thread dispatcher: on top of the base VM it keeps the module
cache, and the current grammar (if any).
*extends `EventDispatcher<BackolonAuditEvents>`*
```ts
constructor(importer: Importer): BackolonVM
```
**Properties:**
- `builtins: Module`
- `importer: Importer`
- `modules: Record<string, Module>`
**Methods:**
- `getModule(resolved: URL): Module | undefined`
- `createAndCacheModule(name: URL, parent: Module | null): Module`
- `addTaskRaw(id: string, priority: number, form: CSTNode<any>, env: Env, exclusive: boolean): Task`
- `startThread(url: URL, source?: string): Task` — Start a thread running the module at `url` as a main module, and return
the thread. The module is imported as a main module and its body runs on
the new thread; the thread's result is the module.

If `source` is given, it is the module's source text, used instead of
fetching the file at `url` -- for a REPL or a /command, where the code
has no file behind it but still needs a URL to be a module at.
- `eval(form: CSTNode<any>, env: Env): any` — Evaluate a form to completion on an ad-hoc task and return its value,
synchronously. The evaluation must not yield a promise: if it does, it
has gone async, and this throws -- use evalAsync for evaluations
that may await host operations.
- `evalAsync(form: CSTNode<any>, env: Env): Promise<any>` — Evaluate a form to completion on an ad-hoc task, awaiting each promise it
yields as it settles, and return a promise for its value.
- `call(f: Callable<any, any>, thisArg: any, args: any[], env: Env): any` — Call a callable with already-computed arguments on an ad-hoc task and
return its value, synchronously.
- `runAll(): boolean` — Step the highest-priority tasks that are not waiting on a promise. Does
not actually return any result for a task.
- `waitForAll(): Promise<void>` — Calls `await new Promise(r =&gt; setImmediate(r))` at least twice, in order
to force recently-resolved promises to run their handlers and start up a
suspended task.

### `Task`
*extends `EventDispatcher<TaskEvents>`*
```ts
constructor(vm: BackolonVM, id: string, priority: number): Task
```
**Properties:**
- `grammar: Readonly<Record<string, GrammarEntry<string, BackolonGrammarHooks>>>`
- `memo: Memo<any>`
- `gen: TaskGen<any>`
- `vm: BackolonVM`
- `id: string`
- `priority: number`
- `done: boolean` — Whether the task's generator has returned or thrown.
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
- `sync(): void` — Throw an error _into_ the generator, if the generator is supposed to be
sync and yielded instead.
- `eval(form: CSTNode<any>, ctx: Context, wrappers: WrapperClass[]): TaskGen<any>` — Evaluate a form: call its grammar entry's run handler through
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

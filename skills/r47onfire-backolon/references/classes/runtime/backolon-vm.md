# Classes

## runtime

### `BackolonVM`
The Backolon VM, storing the module cache and handling task scheduling and
audit events.
*extends `EventDispatcher<BackolonAuditEvents, void>`*
```ts
constructor(importer: Importer): BackolonVM
```
**Properties:**
- `builtins: LazyBuiltinModule`
- `platform: PlatformInfo` — What the VM can say about its host (host, runtime, version, os,
architecture), detected from the Javascript environment. This exact
object is `core:sys`'s `platform`, so a host describing itself
differently -- a game console, a wasm sandbox -- patches the fields here
(in its constructor, after `super()`, or any time before scripts read
them) rather than replacing the object.
- `features: Set<string>` — The Lisp-style trait set scripts test with `in`: by default the
implementation, host, runtime, os, and architecture, omitting whatever
the host does not report. This exact set is `core:sys`'s `features`,
live: a host adds its own traits by mutating the set
(`vm.features.add(...)`), at construction or later, and scripts see the
change. Do not replace the set; `core:sys` holds this one.
- `argv: string[]` — The command-line arguments scripts read as `core:sys`'s `argv`: by
convention `argv[0]` is the program (the script file, or "-c"/"-e"/"-"
for code run directly) and the rest are its arguments. Empty unless the
host fills it -- the CLI does, from its own command line. This exact
array is `core:sys`'s `argv`, live, so push into it rather than replacing
it.
- `sources: SourceMap` — Source texts for traceback snippets, by the href of the URL a span names:
every file this VM loads (the builtins included), -c/-e/stdin and REPL
cell texts, eval() strings, and g.parse() inputs are recorded here as
they are loaded or parsed. Keyed by href, not by URL object, because two
URL objects with the same href name the same source; recording a href
again replaces its text (a REPL cell re-run under the same URL). Entries
live as long as the VM does.
- `importer: Importer`
- `modules: Record<string, Module>`
**Methods:**
- `registerSource(url: URL, text: string): void` — Record `text` as the source that spans naming `url` point into.
- `registerAnonymousSource(prefix: string, text: string): URL` — Record `text` under a fresh `prefix:N` URL and return it, for a source
with no file of its own (an eval() string, a g.parse() input): each call
gets a name no other text on this VM has, so spans from different texts
never collide in sources.
- `createTask(id: string, priority: number): Task` — Create a task on this VM. Every task the VM starts -- the builtins load
in this constructor, module loads, startThread, addTaskRaw,
and the ad-hoc tasks behind eval, call, and evalText
-- is made through here, so a subclass can override it to return a
Task subclass whose `eval` inspects (or transforms, or rejects)
every value evaluation produces: the sandboxing hook. For example, a task
that looks at evaluations and refuses to hand back host objects.

Beware: this is called from the BackolonVM constructor (to load the
builtins module), before a subclass's field initializers have run, so an
override must not rely on subclass instance state being initialized yet
-- initialize lazily (`this.count ??= 0`, with the field declared
`declare` so its definition does not wipe the lazily-recorded value
afterwards) or keep the state on the task.
- `addAuditHook(hook: Callable<any, any>): void` — Register a script callable as an audit hook. It will be called
(synchronously) on every audit event. A hook that throws an error
prevents the operation that raised the event. Hooks are turned off while
a hook runs, to prevent infinite recursion.

Registering a hook is itself auditable (the `add_audit_hook` event, which
is fired _before_ the new hook is added, again to prevent infinite
recursion).
- `emit(name: keyof BackolonAuditEvents, arg?: any): void` — Fires the named event with arg (omitted for void events), calling its
handlers in subscription order.
- `getModule(resolved: URL): Module | undefined`
- `cacheModule<T>(mod: T): T` — Register a module in the cache under its id, and return it.
- `createAndCacheModule(name: URL, parent: Module | null, baseURL?: URL): Module`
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
- `callAsync(f: Callable<any, any>, thisArg: any, args: any[], env: Env, module?: Module): Promise<any>` — Call a callable with already-computed arguments on an ad-hoc task,
awaiting each promise it yields as it settles. The module scoping is the
same as eval.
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
- `inputhook(ctx: Context, prompt?: unknown, stream?: unknown): TaskGen<string | null>` — Called whenever the builtin function "input" is called. Returns null on
EOF.
- `on<N>(name: N, action: (arg: BackolonAuditEvents[N]) => void): EventSubscriptionController<void>` — Subscribes action to the named event; returns the subscription controller
(pause/stop/owner). Returning STOP_EVENT from action also
unsubscribes it.
- `onF<N>(name: N, filter: BackolonAuditEvents[N] extends [X, any] ? X | X[] : never, action: BackolonAuditEvents[N] extends [any, Y] ? EventCallback<Y> : never): EventSubscriptionController<void>` — Like on, for events whose argument is a [key, payload] pair: action
receives the payload only when key equals filter (or is included in it,
if filter is an array).
- `onP<N>(name: N, predicate: BackolonAuditEvents[N] extends [X, any] ? (x: X) => boolean : never, action: BackolonAuditEvents[N] extends [any, Y] ? EventCallback<Y> : never): EventSubscriptionController<void>` — Like on, for events whose argument is a [key, payload] pair: action
receives the payload only when predicate(key) is true.
- `once<N>(name: N, action: (arg: BackolonAuditEvents[N]) => void): EventSubscriptionController<void>` — Subscribes action to the named event for a single firing; returns the
subscription controller.
- `next<N>(name: N): Promise<BackolonAuditEvents[N]>` — A promise resolving with the argument of the next (unpaused) firing of
the named event.
- `off(name: keyof BackolonAuditEvents): void` — Removes all the handlers for a given event name
- `clear(): void` — Removes the handlers for every event
- `numListeners(name: keyof BackolonAuditEvents): number` — How many handlers are subscribed to the named event.

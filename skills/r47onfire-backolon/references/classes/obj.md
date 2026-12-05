# Classes

## obj

### `NativelyCallable`
Base class for anything that can be called natively. It implements
SIGNATURE.
```ts
constructor<P, R>(signature: P): NativelyCallable<P, R>
```
**Properties:**
- `[SIGNATURE]: P`
**Methods:**
- `run(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, thisArg: any, realArgs: Tuple<any, SignatureToParameters<P>["length"]>): TaskGen<R>`

### `Builtin`
A real function wrapped up as a Callable, together with the signature its
calls are bound and evaluated against. This is the bottom of every `__call__`
chain: callValue unwraps layers of duck-typed callables until it
reaches a Builtin, and the Builtin's function is the one real function it
calls. A Builtin knows its own signature: it carries it under
SIGNATURE, where signature resolution reads it.
*extends `NativelyCallable<P, R>`*
```ts
constructor<P, R>(func: BuiltinFunc<P, R>, signature: P): Builtin<P, R>
```
**Properties:**
- `func: BuiltinFunc<P, R>`
- `[SIGNATURE]: P`
**Methods:**
- `run(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, thisArg: any, realArgs: Tuple<any, SignatureToParameters<P>["length"]>): TaskGen<R>`

### `Wrapper`
A value that wraps another value: produces the wrapped value from
__unwrap__. Task.eval unwraps every value it returns, unless
the wrapper is an instance of a wrapper class the caller is prepared to
receive.
```ts
constructor(): Wrapper
```
**Properties:**
- `__unwrap__: Builtin<Signature<[], never, [], never>, any>` — Produce the wrapped value.

The default value is a Builtin that simply calls unwrap; a
subclass may replace it with another Callable after `super()`.
**Methods:**
- `unwrap(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>): TaskGen<any>`

### `TailCall`
A form's run handler returns this to say "my value is this other form's
value" -- a parenthesized form's inner form, a sequence block's last form, a
let's bindings. Task.eval handles it specially and evaluates the
wrapped form on the spot, with the whitelist the original caller passed, so a
wrapper the inner form produces reaches that caller instead of being
unexpectedly unwrapped on the way through.

TailCall.__unwrap__ is the same evaluation with no whitelist, for any
path that unwraps it outside of eval's inline handling.
*extends `Wrapper`*
```ts
constructor(form: CSTNode<any>, env: Env): TailCall
```
**Properties:**
- `form: CSTNode<any>` — The form to evaluate in the returning form's place.
- `env: Env` — The environment to evaluate it in (a forwarder may cross scopes).
*Inherits 1 properties from `Wrapper` — see [`Wrapper`](../wrapper.md)*
**Methods:**
- `unwrap(task: Task, _env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>): TaskGen<any>`

### `Ref`
A reference to an assignable slot, with a `__get__` and a `__set__` to read
and write it.

Per-location semantics live in subclasses. `__get__` and `__set__` are
Callables over getValue and assign; a subclass that
only stores values overrides getValue and setValue; a
subclass that wants control over the right-hand side's evaluation overrides
assign instead.
```ts
constructor(): Ref
```
**Properties:**
- `__get__: Builtin<Signature<[], never, [], never>, any>` — Default: dispatch directly to getValue.
- `__set__: Builtin<Signature<["value"], never, [], never>, any>` — Default: dispatch directly to assign.
**Methods:**
- `[hasInstance](x: unknown): x is Ref` — Ref is duck typed - anything with a `__get__` and `__set__` is considered
a Ref.
- `assign(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, form: CSTNode<any>): TaskGen<any>` — Default: evaluate the form, store the value, and return it (assignment is
an expression). Override this in subclasses that need to skip evaluation
of values.
- `getValue(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>): TaskGen<any>` — Read this location's current value.
- `setValue(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, value: any): TaskGen<void>` — Store an already-computed value in this location.

### `NameRef`
A reference to a variable: reads and writes go through the Env.
*extends `Ref`*
```ts
constructor(env: Env, name: string): NameRef
```
**Properties:**
- `env: Env` — The environment the name was looked up in (Env finds the scope that
defines it).
- `name: string`
*Inherits 2 properties from `Ref` — see [`Ref`](../ref.md)*
**Methods:**
- `[hasInstance](x: unknown): x is Ref` — Ref is duck typed - anything with a `__get__` and `__set__` is considered
a Ref.
- `getValue(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>): TaskGen<any>` — Read this location's current value.
- `setValue(task: Task, _env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, value: any): TaskGen<void>` — Store an already-computed value in this location.
- `assign(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, form: CSTNode<any>): TaskGen<any>` — Default: evaluate the form, store the value, and return it (assignment is
an expression). Override this in subclasses that need to skip evaluation
of values.

### `IndexRef`
A reference to `container[key]`: the container and key are evaluated once,
when the ref is built.
*extends `Ref`*
```ts
constructor(container: any, key: any): IndexRef
```
**Properties:**
- `container: any`
- `key: any`
*Inherits 2 properties from `Ref` — see [`Ref`](../ref.md)*
**Methods:**
- `[hasInstance](x: unknown): x is Ref` — Ref is duck typed - anything with a `__get__` and `__set__` is considered
a Ref.
- `getValue(): TaskGen<any>` — Read this location's current value.
- `setValue(_task: Task, _env: Env, _traceback: LinkedList<StackTreeNode>, _handlers: LinkedList<TryCatchHandler>, value: any): TaskGen<void>` — Store an already-computed value in this location.
- `assign(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, form: CSTNode<any>): TaskGen<any>` — Default: evaluate the form, store the value, and return it (assignment is
an expression). Override this in subclasses that need to skip evaluation
of values.

### `RefWrapper`
The wrapper a location-producing form evaluates to: evaluation reads it (its
unwrap is the reference's `__get__`), while a caller that whitelists wrappers
-- the assignment machinery -- receives it whole and resolves it back to the
reference inside.
*extends `Wrapper`*
```ts
constructor(ref: Ref): RefWrapper
```
**Properties:**
- `ref: Ref`
*Inherits 1 properties from `Wrapper` — see [`Wrapper`](../wrapper.md)*
**Methods:**
- `unwrap(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>): TaskGen<any>`

### `None`
A dead reference used as an intermediary in a `?.` chain to denote once a
link's base was null or undefined. The chain is dead, and everything done
through it -- reads, writes, calls -- must quietly do nothing instead of
crashing.

A None is a Ref like any other, so it can be captured with `&`,
stored, and returned without evaporating. Reading it via `__get__` gives the
null or undefined it wraps. Writing it (via `__set__`, which is lazy)
discards the write and returns the None itself, so an assignment through the
chain never evaluates the right-hand side. Calling it is likewise lazy and
returns the None itself, so a call on the chain evaluates no arguments and
the chain stays dead for the next link.
*extends `Ref`*
*implements `CallableObject<typeof LAZY_ARGUMENTS_SIG, None>`*
```ts
constructor(value: null | undefined): None
```
**Properties:**
- `[hasInstance]: (x: unknown) => x is None` — Unlike Ref's, None is not duck-typed, so it goes by the usual
instanceof check by setting this to `undefined` at runtime.
- `value: null | undefined` — The null or undefined the dead chain started from.
- `__call__: Builtin<Signature<[], "arguments", [], "kwargs">, None>` — Calls are discarded as well: everything lazy, returns the None.
*Inherits 2 properties from `Ref` — see [`Ref`](../ref.md)*
**Methods:**
- `getValue(): TaskGen<any>` — Read this location's current value.
- `setValue(): TaskGen<void>` — A computed write (compound assignment, destructuring) is discarded.
- `assign(): TaskGen<any>` — Default: evaluate the form, store the value, and return it (assignment is
an expression). Override this in subclasses that need to skip evaluation
of values.

### `NoneWrapper`
The wrapper a dot expression produces around a None, as it produces a
RefWrapper around any other reference: evaluation reads it (its
unwrap is the None's `__get__`, so a plain read of the chain yields the
wrapped null or undefined), while the assignment machinery resolves it back
to the None inside.
*extends `RefWrapper`*
```ts
constructor(none: None): NoneWrapper
```
*Inherits 2 properties from `RefWrapper` — see [`RefWrapper`](../refwrapper.md)*
**Methods:**
- `unwrap(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>): TaskGen<any>`

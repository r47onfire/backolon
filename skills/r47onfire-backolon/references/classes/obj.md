# Classes

## obj

### `NativelyCallable`
Base class for anything that can be called natively. It implements
SIGNATURE.

NOTE: This is a subclass of CallableClass so `typeof someCallable ===
"function"`.
*extends `CallableClass`*
*implements `Documented`*
```ts
constructor<P, R>(signature: P, doc?: string): NativelyCallable<P, R>
```
**Properties:**
- `name: string` (optional)
- `__doc__: string | undefined`
- `[SIGNATURE]: P`
**Methods:**
- `run(ctx: Context, thisArg: any, realArgs: Tuple<any, SignatureToParameters<P>["length"]>): TaskGen<R>`
- `__invoke(args: any[]): any` — Called when the object is invoked as a function (i.e. `this(...)`)
- `__construct(args: any[]): any` — Called when the object is invoked as a class constructor (i.e. `new
this(...)`)

### `Builtin`
A Javascript function wrapped up as a Callable, together with the signature
its calls are bound and evaluated against.
*extends `NativelyCallable<P, R>`*
```ts
constructor<P, R>(func: BuiltinFunc<P, R>, signature: P, doc?: string): Builtin<P, R>
```
**Properties:**
- `func: BuiltinFunc<P, R>`
- `name: string` (optional)
- `__doc__: string | undefined`
- `[SIGNATURE]: P`
**Methods:**
- `internal(): this` — Mark this builtin as plumbing rather than a real function, which hides it
from tracebacks.
- `run(ctx: Context, thisArg: any, realArgs: Tuple<any, SignatureToParameters<P>["length"]>): TaskGen<R>`
- `__invoke(args: any[]): any` — Called when the object is invoked as a function (i.e. `this(...)`)
- `__construct(args: any[]): any` — Called when the object is invoked as a class constructor (i.e. `new
this(...)`)

### `CallableClass`
Callable hack from https://stackoverflow.com/a/78553691. Subclasses of this
are actually functions, so `typeof instance === "function"`.
*extends `(Anonymous class)<this>`*
```ts
constructor(): CallableClass
```
**Methods:**
- `__invoke(args: any[]): any` — Called when the object is invoked as a function (i.e. `this(...)`)
- `__construct(args: any[]): any` — Called when the object is invoked as a class constructor (i.e. `new
this(...)`)

### `NoTruthValue`
A value with no truth value: testing it is an error.
```ts
constructor(): NoTruthValue
```
**Properties:**
- `errorKey: keyof BackolonErrorArgs`
**Methods:**
- `__bool__(ctx: Context): TaskGen<boolean>`

### `EllipsisType`
A value with no truth value: testing it is an error.
*extends `NoTruthValue`*
```ts
constructor(): EllipsisType
```
*Inherits 1 properties from `NoTruthValue` — see [`NoTruthValue`](../notruthvalue.md)*
**Methods:**
- `__bool__(ctx: Context): TaskGen<boolean>`

### `None`
A dead reference used as an intermediary in a `?.` chain to denote once a
link's base was null or undefined. The chain is dead, and everything done
through it -- reads, writes, calls, deletions -- must quietly do nothing
instead of crashing.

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
- `__bool__: Builtin<Signature<[], never, [], never>, boolean>`
*Inherits 5 properties from `Ref` — see [`Ref`](../ref.md)*
**Methods:**
- `isRealRef<T>(obj: unknown, class_: (args: any[]) => T): obj is T`
- `get(): TaskGen<any>` — Read this location's current value.
- `set(): TaskGen<void>` — A computed write (compound assignment, destructuring) is discarded.
- `assign(): TaskGen<any>` — Default: evaluate the form, store the value, and return it (assignment is
an expression). Override this in subclasses that need to skip evaluation
of values.
- `del(): TaskGen<void>` — Deletion is discarded too.

### `NoneWrapper`
The wrapper a dot expression produces around a None, as it produces a
RefWrapper around any other reference: evaluation reads it (its
unwrap is the None's `__get__`, so a plain read of the chain yields the
wrapped null or undefined), while the assignment machinery resolves it back
to the None inside.
*extends `RefWrapper`*
```ts
constructor(none: None, ctx?: Context): NoneWrapper
```
*Inherits 3 properties from `RefWrapper` — see [`RefWrapper`](../refwrapper.md)*
**Methods:**
- `unwrap(ctx: Context): TaskGen<any>`

### `Ref`
A reference to an assignable slot, with a `__get__` and a `__set__` to read
and write it, and a `__del__` to delete it.

Per-location semantics live in subclasses. `__get__` and `__set__` are
Callables over get and assign; a subclass that only
stores values overrides get and set; a subclass that wants
control over the right-hand side's evaluation overrides assign
instead.
```ts
constructor(): Ref
```
**Properties:**
- `__get__: Builtin<Signature<[], never, [], never>, any>` — Default: dispatch directly to get.
- `__set__: Builtin<Signature<["value"], never, [], never>, any>` — Default: dispatch directly to assign. (Does not dispatch to
set since that expects the value to be evaluated first; the
default assign does that and then passes it to set.)
- `__del__: Builtin<Signature<[], never, [], never>, void>` — Default: dispatch directly to del.
- `hasThis: boolean` — True if this reference can supply a "this" context.
- `this_: unknown` — The value of the reference's "this" context, if hasThis is true.
**Methods:**
- `isRealRef<T>(obj: unknown, class_: (args: any[]) => T): obj is T`
- `[hasInstance](x: unknown): x is { __get__: unknown; __set__: unknown }` — Ref is normally duck typed - anything with a `__get__` and `__set__` is
considered a Ref.
- `assign(ctx: Context, form: CSTNode<any>): TaskGen<any>` — Default: evaluate the form, store the value, and return it (assignment is
an expression). Override this in subclasses that need to skip evaluation
of values.
- `get(ctx: Context): TaskGen<any>` — Read this location's current value.
- `set(ctx: Context, value: any): TaskGen<void>` — Store an already-computed value in this location.
- `del(ctx: Context): TaskGen<void>` — Delete the location this reference denotes. The default fails
unconditionally (a subclass whose locations can be deleted overrides
this).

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
*Inherits 5 properties from `Ref` — see [`Ref`](../ref.md)*
**Methods:**
- `isRealRef<T>(obj: unknown, class_: (args: any[]) => T): obj is T`
- `[hasInstance](x: unknown): x is { __get__: unknown; __set__: unknown }` — Ref is normally duck typed - anything with a `__get__` and `__set__` is
considered a Ref.
- `get(ctx: Context): TaskGen<any>` — Read this location's current value.
- `del(ctx: Context): TaskGen<void>` — Delete the location this reference denotes. The default fails
unconditionally (a subclass whose locations can be deleted overrides
this).
- `set(ctx: Context, value: any): TaskGen<void>` — Store an already-computed value in this location.
- `assign(ctx: Context, form: CSTNode<any>): TaskGen<any>` — Default: evaluate the form, store the value, and return it (assignment is
an expression). Override this in subclasses that need to skip evaluation
of values.

### `MemberRef`
A reference to a member of a container. Reads and writes dispatch through the
container's member-access dunders -- which ones depends on how the member was
addressed (see AttrRef and ItemRef).
*extends `Ref`*
```ts
constructor(container: any, key: any): MemberRef
```
**Properties:**
- `container: any`
- `key: any`
- `getDunder: string` — The dunder a read of this reference dispatches through.
- `setDunder: string` — The dunder a write of this reference dispatches through.
- `delDunder: string` — The dunder a deletion of this reference dispatches through.
*Inherits 5 properties from `Ref` — see [`Ref`](../ref.md)*
**Methods:**
- `isRealRef<T>(obj: unknown, class_: (args: any[]) => T): obj is T`
- `[hasInstance](x: unknown): x is { __get__: unknown; __set__: unknown }` — Ref is normally duck typed - anything with a `__get__` and `__set__` is
considered a Ref.
- `get(ctx: Context): TaskGen<any>` — Read this location's current value.
- `set(ctx: Context, value: any): TaskGen<void>` — Store an already-computed value in this location.
- `del(ctx: Context): TaskGen<void>` — Delete the location this reference denotes. The default fails
unconditionally (a subclass whose locations can be deleted overrides
this).
- `assign(ctx: Context, form: CSTNode<any>): TaskGen<any>` — Default: evaluate the form, store the value, and return it (assignment is
an expression). Override this in subclasses that need to skip evaluation
of values.

### `AttrRef`
A reference to `container.name`. Binds `this` as well.
*extends `MemberRef`*
```ts
constructor(container: any, key: any): AttrRef
```
*Inherits 9 properties from `MemberRef` — see [`MemberRef`](../memberref.md)*
**Methods:**
- `isRealRef<T>(obj: unknown, class_: (args: any[]) => T): obj is T`
- `[hasInstance](x: unknown): x is { __get__: unknown; __set__: unknown }` — Ref is normally duck typed - anything with a `__get__` and `__set__` is
considered a Ref.
- `get(ctx: Context): TaskGen<any>` — Read this location's current value.
- `set(ctx: Context, value: any): TaskGen<void>` — Store an already-computed value in this location.
- `del(ctx: Context): TaskGen<void>` — Delete the location this reference denotes. The default fails
unconditionally (a subclass whose locations can be deleted overrides
this).
- `assign(ctx: Context, form: CSTNode<any>): TaskGen<any>` — Default: evaluate the form, store the value, and return it (assignment is
an expression). Override this in subclasses that need to skip evaluation
of values.

### `ItemRef`
A reference to `container.(key)`. Does not bind `this`.
*extends `MemberRef`*
```ts
constructor(container: any, key: any): ItemRef
```
*Inherits 10 properties from `MemberRef` — see [`MemberRef`](../memberref.md)*
**Methods:**
- `isRealRef<T>(obj: unknown, class_: (args: any[]) => T): obj is T`
- `[hasInstance](x: unknown): x is { __get__: unknown; __set__: unknown }` — Ref is normally duck typed - anything with a `__get__` and `__set__` is
considered a Ref.
- `get(ctx: Context): TaskGen<any>` — Read this location's current value.
- `set(ctx: Context, value: any): TaskGen<void>` — Store an already-computed value in this location.
- `del(ctx: Context): TaskGen<void>` — Delete the location this reference denotes. The default fails
unconditionally (a subclass whose locations can be deleted overrides
this).
- `assign(ctx: Context, form: CSTNode<any>): TaskGen<any>` — Default: evaluate the form, store the value, and return it (assignment is
an expression). Override this in subclasses that need to skip evaluation
of values.

### `Wrapper`
A value that wraps another value: produces the wrapped value from
__unwrap__. Task.eval unwraps every value it returns, unless
the wrapper is an instance of a wrapper class the caller is prepared to
receive.
```ts
constructor(ctx?: Context): Wrapper
```
**Properties:**
- `__unwrap__: Builtin<Signature<[], never, [], never>, any>` — Produce the wrapped value.

The default value is a Builtin that simply calls unwrap; a
subclass may replace it with another Callable after `super()`.

Unwrapping adopts the traceback of the context the wrapper was created
in, if it carries one: the wrapped value was produced there, so an error
reading it blames the producing form, not whatever later code happened to
unwrap it. The unwrap site's handlers and environment still apply -- only
the traceback is the creation point's.
- `ctx: Context` (optional) — The context the wrapper was created in, if any. A form's run handler
receives a context already carrying that form's traceback frame, so
passing it through is all a producing form has to do. Wrappers
created outside of a builtin (rare, but possible), with no producing
form, omit it and unwrap under the unwrap site's traceback.
**Methods:**
- `unwrap(ctx: Context): TaskGen<any>`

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
constructor(form: CSTNode<any>, env: Env, ctx?: Context): TailCall
```
**Properties:**
- `form: CSTNode<any>` — The form to evaluate in the returning form's place.
- `env: Env` — The environment to evaluate it in (a forwarder may cross scopes).
*Inherits 2 properties from `Wrapper` — see [`Wrapper`](../wrapper.md)*
**Methods:**
- `unwrap(ctx: Context): TaskGen<any>`

### `MacroWrapper`
A form produced as the result of a macro call. Evaluation unwraps it by
evaluating the form in the environment of the code that received it -- the
expansion happens where the result lands, not where it was made -- under a
MACRO_EXPANSION_RESULT traceback frame. A callable that wants its result
treated as code to expand (rather than as a value) returns one of these.
*extends `Wrapper`*
```ts
constructor(form: CSTNode<any>, ctx?: Context): MacroWrapper
```
**Properties:**
- `name: string` (optional)
- `form: CSTNode<any>` — The form to evaluate in the receiving code's place.
*Inherits 2 properties from `Wrapper` — see [`Wrapper`](../wrapper.md)*
**Methods:**
- `unwrap(ctx: Context): TaskGen<any>`

### `RefWrapper`
The wrapper a location-producing form evaluates to: evaluation reads it (its
unwrap is the reference's `__get__`), while a caller that whitelists wrappers
-- the assignment machinery -- receives it whole and resolves it back to the
reference inside.
*extends `Wrapper`*
```ts
constructor(ref: Ref, ctx?: Context): RefWrapper
```
**Properties:**
- `ref: Ref`
*Inherits 2 properties from `Wrapper` — see [`Wrapper`](../wrapper.md)*
**Methods:**
- `unwrap(ctx: Context): TaskGen<any>`

### `LetWrapper`
The wrapper a simple `let` evaluates to: the references it declared, plus the
let's value (the last binding's value). Evaluation unwraps it to that value,
so a `let` in a value position behaves exactly as before; a caller that
whitelists wrappers -- `export`, so `export let x = 1` exports x -- receives
the declared references whole.
*extends `Wrapper`*
```ts
constructor(refs: readonly Ref[], value: any, ctx?: Context): LetWrapper
```
**Properties:**
- `refs: readonly Ref[]` — The locations the let declared, in declaration order.
- `value: any` — The let's value: the last binding's value.
*Inherits 2 properties from `Wrapper` — see [`Wrapper`](../wrapper.md)*
**Methods:**
- `unwrap(_ctx: Context): TaskGen<any>`

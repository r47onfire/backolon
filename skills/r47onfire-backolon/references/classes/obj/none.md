# Classes

## obj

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
- `hasThis: boolean` — True if this reference can supply a "this" context.
- `this_: undefined` — The value of the reference's "this" context, if hasThis is true.
- `value: null | undefined` — The null or undefined the dead chain started from.
- `__call__: Builtin<Signature<[], "arguments", [], "kwargs">, None>` — Calls are discarded as well: everything lazy, returns the None.
- `__bool__: Builtin<Signature<[], never, [], never>, boolean>`
- `__get__: Builtin<Signature<[], never, [], never>, any>` — Default: dispatch directly to get.
- `__set__: Builtin<Signature<["value"], never, [], never>, any>` — Default: dispatch directly to assign. (Does not dispatch to
set since that expects the value to be evaluated first; the
default assign does that and then passes it to set.)
- `__del__: Builtin<Signature<[], never, [], never>, void>` — Default: dispatch directly to del.
**Methods:**
- `isRealRef<T>(obj: unknown, class_: (args: any[]) => T): obj is T`
- `get(): TaskGen<any>` — Read this location's current value.
- `set(): TaskGen<void>` — A computed write (compound assignment, destructuring) is discarded.
- `assign(): TaskGen<any>` — Default: evaluate the form, store the value, and return it (assignment is
an expression). Override this in subclasses that need to skip evaluation
of values.
- `del(): TaskGen<void>` — Deletion is discarded too.

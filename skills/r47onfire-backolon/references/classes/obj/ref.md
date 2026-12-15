# Classes

## obj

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

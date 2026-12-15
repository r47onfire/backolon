# Classes

## obj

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
- `get(ctx: Context): TaskGen<any>` — Read this location's current value.
- `set(ctx: Context, value: any): TaskGen<void>` — Store an already-computed value in this location.
- `del(ctx: Context): TaskGen<void>` — Delete the location this reference denotes. The default fails
unconditionally (a subclass whose locations can be deleted overrides
this).
- `assign(ctx: Context, form: CSTNode<any>): TaskGen<any>` — Default: evaluate the form, store the value, and return it (assignment is
an expression). Override this in subclasses that need to skip evaluation
of values.

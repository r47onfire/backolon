# Classes

## obj

### `ItemRef`
A reference to `container.(key)`. Does not bind `this`.
*extends `MemberRef`*
```ts
constructor(container: any, key: any): ItemRef
```
**Properties:**
- `hasThis: false` — True if this reference can supply a "this" context.
- `this_: undefined` — The value of the reference's "this" context, if hasThis is true.
- `getDunder: "__getitem__"` — The dunder a read of this reference dispatches through.
- `setDunder: "__setitem__"` — The dunder a write of this reference dispatches through.
- `delDunder: "__delitem__"` — The dunder a deletion of this reference dispatches through.
- `container: any`
- `key: any`
- `__get__: Builtin<Signature<[], never, [], never>, any>` — Default: dispatch directly to get.
- `__set__: Builtin<Signature<["value"], never, [], never>, any>` — Default: dispatch directly to assign. (Does not dispatch to
set since that expects the value to be evaluated first; the
default assign does that and then passes it to set.)
- `__del__: Builtin<Signature<[], never, [], never>, any>` — Default: dispatch directly to del.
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

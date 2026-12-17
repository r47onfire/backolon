# Classes

## obj

### `BoundRef`
A Ref-valued attribute, bound to the receiver it was accessed through -- the
reference counterpart of a bound method.

When attribute lookup finds a duck-typed Ref as the attribute's value (a
`property` on a class, or any object with `__get__`/`__set__`), it instead
hands back a wrapped BoundRef, so a value position unwraps it by reading, an
assignment target position writes through it, and `del` deletes through it.
The duck Ref's `__get__`/`__set__`/ `__del__` run with `@` bound to the
receiver, exactly as a method found on the class would; any state of its own
lives in its closure (a property's fget/fset/fdel are captured that way).
Access through the class itself does not bind: `Foo.x` is the property
object, so it can be inspected, derived from (`Foo.x.getter(f)`), and patched
live (`Foo.x = ...`), and existing instances see the patch on their next
lookup.

A real Ref instance stored as an attribute already denotes a location, so it
is returned directly instead of being rebound.
*extends `Ref`*
```ts
constructor(refValue: any, receiver: any): BoundRef
```
**Properties:**
- `hasThis: true` — True if this reference can supply a "this" context.
- `refValue: any` — The duck-typed (or real) Ref found as the attribute value.
- `receiver: any` — The receiver the attribute was accessed through.
- `__get__: Builtin<Signature<[], never, [], never>, any>` — Default: dispatch directly to get.
- `__set__: Builtin<Signature<["value"], never, [], never>, any>` — Default: dispatch directly to assign. (Does not dispatch to
set since that expects the value to be evaluated first; the
default assign does that and then passes it to set.)
- `__del__: Builtin<Signature<[], never, [], never>, any>` — Default: dispatch directly to del.
**Methods:**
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

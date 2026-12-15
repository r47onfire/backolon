# Classes

## runtime/stdlib

### `RuleHandle`
A reference to one rule of a target module's grammar. Reading it gives the
handle; assignment hooks record patch operations (see module docs).
*extends `Ref`*
```ts
constructor(target: Module, name: string): RuleHandle
```
**Properties:**
- `hasThis: true` — True if this reference can supply a "this" context.
- `target: Module`
- `name: string`
- `__iadd__: Builtin<any, any>`
- `__isub__: Builtin<any, any>`
- `__getattr__: Builtin<any, any>`
- `__setattr__: Builtin<any, any>`
- `replace: Builtin<any, any>` — OverrideAlt: replace the selected alternative.
- `override: Builtin<any, any>` — OverrideRule: replace the whole entry.
- `insert_above: Builtin<any, any>` — InsertAbove: new rule above this one in the reference chain.
- `__get__: Builtin<Signature<[], never, [], never>, any>` — Default: dispatch directly to get.
- `__set__: Builtin<Signature<["value"], never, [], never>, any>` — Default: dispatch directly to assign. (Does not dispatch to
set since that expects the value to be evaluated first; the
default assign does that and then passes it to set.)
- `__del__: Builtin<Signature<[], never, [], never>, any>` — Default: dispatch directly to del.
**Methods:**
- `isRealRef<T>(obj: unknown, class_: (args: any[]) => T): obj is T`
- `[hasInstance](x: unknown): x is { __get__: unknown; __set__: unknown }` — Ref is normally duck typed - anything with a `__get__` and `__set__` is
considered a Ref.
- `get(_ctx: Context): TaskGen<any>` — Read this location's current value.
- `set(ctx: Context, value: any): TaskGen<any>` — Store an already-computed value in this location.
- `del(ctx: Context): TaskGen<any>` — Delete the location this reference denotes. The default fails
unconditionally (a subclass whose locations can be deleted overrides
this).
- `assign(ctx: Context, form: CSTNode<any>): TaskGen<any>` — Default: evaluate the form, store the value, and return it (assignment is
an expression). Override this in subclasses that need to skip evaluation
of values.

### `GrammarHandle`
The special object `grammar()` returns: members are rule handles.
*extends `Ref`*
```ts
constructor(target: Module): GrammarHandle
```
**Properties:**
- `hasThis: true` — True if this reference can supply a "this" context.
- `target: Module`
- `__getattr__: Builtin<any, any>`
- `__setattr__: Builtin<any, any>`
- `__delattr__: Builtin<any, any>`
- `__get__: Builtin<Signature<[], never, [], never>, any>` — Default: dispatch directly to get.
- `__set__: Builtin<Signature<["value"], never, [], never>, any>` — Default: dispatch directly to assign. (Does not dispatch to
set since that expects the value to be evaluated first; the
default assign does that and then passes it to set.)
- `__del__: Builtin<Signature<[], never, [], never>, any>` — Default: dispatch directly to del.
**Methods:**
- `isRealRef<T>(obj: unknown, class_: (args: any[]) => T): obj is T`
- `[hasInstance](x: unknown): x is { __get__: unknown; __set__: unknown }` — Ref is normally duck typed - anything with a `__get__` and `__set__` is
considered a Ref.
- `get(_ctx: Context): TaskGen<any>` — Read this location's current value.
- `set(ctx: Context, value: any): TaskGen<any>` — Store an already-computed value in this location.
- `assign(ctx: Context, form: CSTNode<any>): TaskGen<any>` — Default: evaluate the form, store the value, and return it (assignment is
an expression). Override this in subclasses that need to skip evaluation
of values.
- `del(ctx: Context): TaskGen<void>` — Delete the location this reference denotes. The default fails
unconditionally (a subclass whose locations can be deleted overrides
this).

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
- `hasThis: boolean` — True if this reference can supply a "this" context.
- `this_: RuleHandle` — The value of the reference's "this" context, if hasThis is true.
- `target: Module`
- `name: string`
- `__iadd__: Builtin<Signature<["alt"], never, [], never>, any>`
- `__isub__: Builtin<Signature<["selector"], never, [], never>, any>`
- `__getattr__: Builtin<Signature<["arg"], never, [], never>, {} | undefined>`
- `__setattr__: Builtin<Signature<["name", "value"], never, [], never>, any>`
- `replace: Builtin<Signature<["selector", "alt"], never, [], never>, any>` — OverrideAlt: replace the selected alternative.
- `override: Builtin<Signature<["arg"], never, [], never>, any>` — OverrideRule: replace the whole entry.
- `insert_above: Builtin<Signature<["name", "entry"], never, [], never>, any>` — InsertAbove: new rule above this one in the reference chain.
- `__get__: Builtin<Signature<[], never, [], never>, any>` — Default: dispatch directly to get.
- `__set__: Builtin<Signature<["value"], never, [], never>, any>` — Default: dispatch directly to assign. (Does not dispatch to
set since that expects the value to be evaluated first; the
default assign does that and then passes it to set.)
- `__del__: Builtin<Signature<[], never, [], never>, void>` — Default: dispatch directly to del.
**Methods:**
- `[hasInstance](x: unknown): x is { __get__: unknown; __set__: unknown }` — Ref is duck typed - anything with a `__get__` and `__set__` is considered
a Ref.
- `get(_ctx: Context): TaskGen<any>` — Read this location's current value.
- `set(ctx: Context, value: any): TaskGen<any>` — Store an already-computed value in this location.
- `del(ctx: Context): TaskGen<any>` — Delete the location this reference denotes. The default fails
unconditionally (a subclass whose locations can be deleted overrides
this).
- `assign(ctx: Context, form: CSTNode<any>): TaskGen<any>` — Default: evaluate the form, store the value, and return it (assignment is
an expression). Override this in subclasses that need to skip evaluation
of values.

### `PatchSet`
A set of new rules, as produced by \grammar{...}: grammar() += patchset adds
every rule (strict addRule each, atomic -- validated as a whole before any is
recorded). A plain record is not a PatchSet and += rejects it, so the
whole-set operation cannot be confused with addAlt.
```ts
constructor(entries: Record<string, Entry>): PatchSet
```
**Properties:**
- `entries: Record<string, Entry>`
- `__getattr__: Builtin<Signature<["arg"], never, [], never>, any>`

### `GrammarHandle`
The special object `grammar()` returns: members are rule handles.
*extends `Ref`*
```ts
constructor(target: Module): GrammarHandle
```
**Properties:**
- `hasThis: boolean` — True if this reference can supply a "this" context.
- `this_: GrammarHandle` — The value of the reference's "this" context, if hasThis is true.
- `target: Module`
- `__iadd__: Builtin<Signature<["patchset"], never, [], never>, any>` — Grammar() += patchset: add every rule in the set, atomically.
- `__getattr__: Builtin<Signature<["arg"], never, [], never>, RuleHandle>`
- `__setattr__: Builtin<Signature<["name", "value"], never, [], never>, any>`
- `__delattr__: Builtin<Signature<["arg"], never, [], never>, any>`
- `__get__: Builtin<Signature<[], never, [], never>, any>` — Default: dispatch directly to get.
- `__set__: Builtin<Signature<["value"], never, [], never>, any>` — Default: dispatch directly to assign. (Does not dispatch to
set since that expects the value to be evaluated first; the
default assign does that and then passes it to set.)
- `__del__: Builtin<Signature<[], never, [], never>, void>` — Default: dispatch directly to del.
**Methods:**
- `[hasInstance](x: unknown): x is { __get__: unknown; __set__: unknown }` — Ref is duck typed - anything with a `__get__` and `__set__` is considered
a Ref.
- `get(_ctx: Context): TaskGen<any>` — Read this location's current value.
- `set(ctx: Context, value: any): TaskGen<any>` — Store an already-computed value in this location.
- `assign(ctx: Context, form: CSTNode<any>): TaskGen<any>` — Default: evaluate the form, store the value, and return it (assignment is
an expression). Override this in subclasses that need to skip evaluation
of values.
- `del(ctx: Context): TaskGen<void>` — Delete the location this reference denotes. The default fails
unconditionally (a subclass whose locations can be deleted overrides
this).

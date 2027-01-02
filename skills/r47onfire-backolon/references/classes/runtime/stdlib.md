# Classes

## runtime/stdlib

### `RuleHandle`
A reference to one rule of a target module's grammar. Reading it gives the
handle; assignment hooks record patch operations (see module docs).
*extends `Ref`*
```ts
constructor(target: GrammarTarget, name: string): RuleHandle
```
**Properties:**
- `hasThis: true` — True if this reference can supply a "this" context.
- `target: GrammarTarget`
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
constructor(target: GrammarTarget): GrammarHandle
```
**Properties:**
- `hasThis: true` — True if this reference can supply a "this" context.
- `target: GrammarTarget`
- `__getattr__: Builtin<any, any>`
- `__setattr__: Builtin<any, any>`
- `__delattr__: Builtin<any, any>`
- `__getitem__: Builtin<any, any>`
- `__setitem__: Builtin<any, any>`
- `__delitem__: Builtin<any, any>`
- `__get__: Builtin<Signature<[], never, [], never>, any>` — Default: dispatch directly to get.
- `__set__: Builtin<Signature<["value"], never, [], never>, any>` — Default: dispatch directly to assign. (Does not dispatch to
set since that expects the value to be evaluated first; the
default assign does that and then passes it to set.)
- `__del__: Builtin<Signature<[], never, [], never>, any>` — Default: dispatch directly to del.
**Methods:**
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

### `IsolatedGrammar`
An explicitly constructed grammar, isolated from every module's grammar: it
starts with only the entries it is given (none by default), patching it
through `.rules` records nothing and affects no module, and `.parse` parses
with it alone. This is for embedding a sub-language (a Knight interpreter,
say) whose syntax must not leak into the host program.
*implements `GrammarTarget`*
```ts
constructor(entries?: Record<string, any> | null): IsolatedGrammar
```
**Properties:**
- `grammar: Record<string, Entry>`
- `rules: GrammarHandle` — Rule handles for this grammar, same operations as `grammar()`.
- `parse: Builtin<any, any>`
- `eval: Builtin<any, any>`
- `tail_eval: Builtin<any, any>`
- `__repr__: Builtin<any, any>` — The unambiguous form of the value, as `repr()` returns it. Container
implementations format their elements by calling `repr()` back, so shared
and cyclic structure gets datum labels.
**Methods:**
- `applyPatches(ops: PatchOp[]): void` — Apply patch operations atomically, throwing a Backolon error.

# Classes

## runtime

### `Env`
Key-value store for managing an environment, with inheritance from parent
environments.
*implements `Subscriptable`, `Container`*
```ts
constructor(parents: readonly Env[], bindings: Map<Identifier, any>): Env
```
**Properties:**
- `constants: Set<Identifier>` — Names defined as constants in this scope; set refuses to change
them
- `unshadowables: Set<Identifier>` — Names defined as unshadowable in this scope; addG refuses to
shadow them
- `watchers: Map<Identifier, RemovableSet<Callable<Signature<[], never, [], never>, void>>>` — Handler blocks registered with watch, by variable name. The
handlers run (in the environment where the variable lives) whenever the
variable is assigned.
- `__getattribute__: Builtin<Signature<["arg"], never, [], never>, any>` — Member access prefers bindings over Javascript properties, so a module
member named e.g. ''grammar'' is not shadowed by Module's own ''grammar''
accessor. Non-binding properties still read through.
- `__getattr__: Builtin<Signature<["arg"], never, [], never>, any>` — Member access on an environment looks up the bindings, following
inheritance.
- `__setattr__: Builtin<Signature<["a", "b"], never, [], never>, any>`
- `__getitem__: Builtin<Signature<["arg"], never, [], never>, any>`
- `__setitem__: Builtin<Signature<["a", "b"], never, [], never>, any>`
- `__delattr__: Builtin<Signature<["arg"], never, [], never>, void>`
- `__delitem__: Builtin<Signature<["arg"], never, [], never>, void>`
- `__contains__: Builtin<Signature<["arg"], never, [], never>, boolean>`
- `parents: readonly Env[]` — Parent environments searched after this one, in order
- `bindings: Map<Identifier, any>` — The bindings defined directly in this scope
**Methods:**
- `find(name: Identifier): Env | undefined` — Returns the Env in which the given variable is defined.
- `watch(name: Identifier, handler: Callable<Signature<[], never, [], never>, void>): () => void` — Registers a handler block to be run whenever the named variable is
assigned in this environment (reactive `always`-style watchers). Returns
a handle that removes the watcher when called.
- `getC(name: Identifier): [value: any, exists: boolean]` — Look up the value, and return its value and whether it exists or not
- `get(name: Identifier): any` — Look up the value, and return its value, or undefined if it doesn't exist
(although undefined may itself be a valid value, so to check if it really
exists, use getC or has.)
- `has(name: Identifier): boolean` — True if this value exists in here or any parent.
- `addG(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any> | Yielded, any, any>` — Defines the value in this scope. Note: bailing on trying to redefine a
constant is not checked here. Only unshadowables is checked
here.
- `add(name: Identifier, value: any): void` — Like addG, but doesn't do any error checking at all.
- `constG(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any> | Yielded, void, any>` — Defines the constant in this scope (always succeeds). Note: bailing on
trying to reassign a constant is not checked here.
- `const(name: Identifier, value: any): void` — Like constG, but doesn't do any error checking at all.
- `reserveG(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any> | Yielded, void, any>` — Defines the constant in this scope that can't be shadowed (always
succeeds). Note: Note: bailing on trying to reassign a constant is not
checked here.
- `reserve(name: Identifier, value: any): void` — Like reserveG, but doesn't do any error checking at all.
- `set(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any> | Yielded, any, any>` — Finds the scope in which this value is defined, and sets it there. If
there are watchers defined for the value, it runs those too.
- `delete(name: Identifier, ctx: Context): Generator<PromiseLike<any> | Yielded, any, any>` — Removes the named binding from the scope that defines it. Constants
(including unshadowables) cannot be removed.

# Functions

## runtime

### `makeValueForm`
A synthetic form (type `value`) that evaluates to a fixed value: how the
result of an unquote is embedded in a template's form.
```ts
makeValueForm(span: Span, value: any): CSTNode<any>
```
**Parameters:**
- `span: Span`
- `value: any`
**Returns:** `CSTNode<any>`

### `formValue`
The value a synthetic `value` form stands for.
```ts
formValue(node: CSTNode<any>): any
```
**Parameters:**
- `node: CSTNode<any>`
**Returns:** `any`

### `showForm`
TODO: reconstruct this from the grammar.
```ts
showForm(node: CSTNode<any>): string
```
**Parameters:**
- `node: CSTNode<any>`
**Returns:** `string`

### `callValue`
```ts
callValue<P, R>(ctx: Context, f: Callable<P, R> | undefined, thisArg: any, args: readonly CSTNode<any>[], computed?: false): TaskGen<R>
```
**Parameters:**
- `ctx: Context`
- `f: Callable<P, R> | undefined`
- `thisArg: any`
- `args: readonly CSTNode<any>[]`
- `computed: false` (optional)
**Returns:** `TaskGen<R>`
**Overloads:**
```ts
callValue<P, R>(ctx: Context, f: Callable<P, R> | undefined, thisArg: any, args: readonly any[], computed: true): TaskGen<R>
```

### `constructValue`
Construct an instance of a value: the construction counterpart of
callValue. Construction is a call to the value's `__new__` with the
value itself as `this` (see ConstructibleObject); the arguments bind
against `__new__`'s signature, not the value's own, so a constructible need
not be callable at all.
```ts
constructValue<P, R>(ctx: Context, f: Callable<P, R> | ConstructibleObject<P, R> | undefined, args: readonly CSTNode<any>[], computed?: false): TaskGen<R>
```
**Parameters:**
- `ctx: Context`
- `f: Callable<P, R> | ConstructibleObject<P, R> | undefined`
- `args: readonly CSTNode<any>[]`
- `computed: false` (optional)
**Returns:** `TaskGen<R>`
**Overloads:**
```ts
constructValue<P, R>(ctx: Context, f: Callable<P, R> | ConstructibleObject<P, R> | undefined, args: readonly any[], computed: true): TaskGen<R>
```

### `toNativeCallable`
Determine a callable's implementation by following the `__call__` chain down
to the native implementation at the bottom (a NativelyCallable).
Everything callable bottoms out at such an implementation, and the bottom is
the one place that knows how the call is bound; layers in between declare
nothing.
```ts
toNativeCallable<P>(ctx: Context, callee: Callable<P, any>, thisArg: any): TaskGen<[NativelyCallable<P, unknown>, unknown, P]>
```
**Parameters:**
- `ctx: Context`
- `callee: Callable<P, any>`
- `thisArg: any`
**Returns:** `TaskGen<[NativelyCallable<P, unknown>, unknown, P]>`

### `doargs`
Bind a call's given arguments against the callee's signature and return the
bound values in signature order, together with the argument form each
parameter was bound from (by parameter name; null for a computed call, and no
entry for a parameter filled from a splat or a computed value), so a callee
can find an argument's location through Context.argForms. Given
arguments are processed one by one according to their parameter's kind;
defaults fill whatever is left.
```ts
doargs<P>(ctx: Context, sig: P, args: readonly CSTNode<any>[], computed?: false): TaskGen<[any[], Readonly<Partial<Record<Identifier, CSTNode<any>>>> | null]>
```
**Parameters:**
- `ctx: Context`
- `sig: P`
- `args: readonly CSTNode<any>[]`
- `computed: false` (optional)
**Returns:** `TaskGen<[any[], Readonly<Partial<Record<Identifier, CSTNode<any>>>> | null]>`
**See:** Signature
**Overloads:**
```ts
doargs<P>(ctx: Context, sig: P, args: readonly any[], computed: true): TaskGen<[any[], Readonly<Partial<Record<Identifier, CSTNode<any>>>> | null]>
```

### `gensym`
Returns a new unique symbol with a unique number description (to
differentiate it in printouts).
```ts
gensym(s: string): symbol
```
**Parameters:**
- `s: string` — default: `"$gensym"`
**Returns:** `symbol`

### `moduleHelper`
Create and cache a builtin module from native `bindings` (installed as
constants, with `docs`), optionally with a Backolon body supplied as a thunk
returning its parsed CST -- the shape the .bk plugin's lazy exports take. The
body is run on first import.
```ts
moduleHelper<T>(vm: BackolonVM, modName: string, bindings: Record<T, any>, docs: Partial<Record<T, string>>, loadBody?: () => CSTNode<any>): LazyBuiltinModule
```
**Parameters:**
- `vm: BackolonVM`
- `modName: string`
- `bindings: Record<T, any>`
- `docs: Partial<Record<T, string>>` — default: `{}`
- `loadBody: () => CSTNode<any>` (optional)
**Returns:** `LazyBuiltinModule`

### `createBuiltinsModule`
```ts
createBuiltinsModule(vm: BackolonVM): LazyBuiltinModule
```
**Parameters:**
- `vm: BackolonVM`
**Returns:** `LazyBuiltinModule`

### `createSysModule`
```ts
createSysModule(vm: BackolonVM): LazyBuiltinModule
```
**Parameters:**
- `vm: BackolonVM`
**Returns:** `LazyBuiltinModule`

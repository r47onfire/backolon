# Functions

## runtime/stdlib

### `createBuiltinsModule`
```ts
createBuiltinsModule(vm: BackolonVM): LazyBuiltinModule
```
**Parameters:**
- `vm: BackolonVM`
**Returns:** `LazyBuiltinModule`

### `createGrammarModule`
```ts
createGrammarModule(vm: BackolonVM): LazyBuiltinModule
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

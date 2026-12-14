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

`exports` seeds the module's export list; by default every native binding is
exported. Pass an explicit list to export only some native bindings (the
Backolon body can still export() more of its own).
```ts
moduleHelper<T>(vm: BackolonVM, modName: string, bindings: Record<T, any>, docs: Partial<Record<T, string>>, loadBody?: () => CSTNode<any>, exports: Iterable<string>): LazyBuiltinModule
```
**Parameters:**
- `vm: BackolonVM`
- `modName: string`
- `bindings: Record<T, any>`
- `docs: Partial<Record<T, string>>` — default: `{}`
- `loadBody: () => CSTNode<any>` (optional)
- `exports: Iterable<string>` — default: `...`
**Returns:** `LazyBuiltinModule`

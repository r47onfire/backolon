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

### `forceToNumber`
`value` as a double, or undefined if it is not a number at all.
```ts
forceToNumber(value: unknown): number | undefined
```
**Parameters:**
- `value: unknown`
**Returns:** `number | undefined`

### `createMathModule`
```ts
createMathModule(vm: BackolonVM): LazyBuiltinModule
```
**Parameters:**
- `vm: BackolonVM`
**Returns:** `LazyBuiltinModule`

### `createOopModule`
```ts
createOopModule(vm: BackolonVM): LazyBuiltinModule
```
**Parameters:**
- `vm: BackolonVM`
**Returns:** `LazyBuiltinModule`

### `createRandomModule`
```ts
createRandomModule(vm: BackolonVM): LazyBuiltinModule
```
**Parameters:**
- `vm: BackolonVM`
**Returns:** `LazyBuiltinModule`

### `createSortModule`
The `core:sort` module: mergesort, insertion_sort, heapsort, and quicksort,
written in Backolon in sort.bk. This file is only the shim that embeds it.
```ts
createSortModule(vm: BackolonVM): LazyBuiltinModule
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

### `bkBody`
The loadBody thunk for a module written in Backolon: pass the `.bk` import
and the module's URL.

This is the unbundled implementation, used when Backolon runs from source
(tests, a consumer importing the package source): the `.bk` import is the
file's path, parsed here at most once per process (parsing per VM wastes a
LOT of time, especially in tests that create a new VM per test).

When bundling, the Backolon plugin -- which a consumer bundling Backolon
already needs for the `.bk` imports themselves -- redirects this module to
`bkBody.bundled.ts`, where the `.bk` import is already a frozen-CST thunk.
That keeps `node:fs` out of bundles entirely, with no build-time define for
the consumer to set.
```ts
bkBody(bkAst: unknown, url: string): () => CSTNode<any>
```
**Parameters:**
- `bkAst: unknown`
- `url: string`
**Returns:** `() => CSTNode<any>`

# Functions

## utils

### `isIdentifier`
Type guard for Identifier.
```ts
isIdentifier(x: unknown): x is Identifier
```
**Parameters:**
- `x: unknown`
**Returns:** `x is Identifier`

### `objectEntries`
Like `Object.entries(x)` but includes own symbol properties as well (it uses
`Reflect.ownKeys()`)
```ts
objectEntries<K, V>(x: Record<K, V>): [K, V][]
```
**Parameters:**
- `x: Record<K, V>`
**Returns:** `[K, V][]`

### `objectValues`
Like `Object.values(x)` but includes values of own symbol properties as well
(it uses `Reflect.ownKeys()`)
```ts
objectValues<T>(x: Record<Identifier, T>): T[]
```
**Parameters:**
- `x: Record<Identifier, T>`
**Returns:** `T[]`

### `prototypeDefaults`
Install shared default members on a class's prototype, so instances don't
each carry their own copy. Use in a static block: `static {
prototypeDefaults(this, { __repr__: ... }); }`, with the members declared
(but not initialized) on the class. Descriptors are taken from `defaults`
itself, so data properties land exactly as assignment would put them
(enumerable, writable, configurable) and accessors stay accessors.
```ts
prototypeDefaults<T, D>(self: (args: any[]) => T, defaults: D & { [K in string | number | symbol]: K extends keyof T ? T[K] : unknown }): void
```
**Parameters:**
- `self: (args: any[]) => T`
- `defaults: D & { [K in string | number | symbol]: K extends keyof T ? T[K] : unknown }`

### `instanceofBypassingSymbolHasInstance`
Same as `obj instanceof class_`, except it does _not_ check the
`Symbol.hasInstance` override on the `class_`, so it only returns true when
the `obj` is genuinely in the prototype chain of `class_`, and is not just a
virtual duck-typed instance.
```ts
instanceofBypassingSymbolHasInstance<T>(obj: unknown, class_: (args: any[]) => T): obj is T
```
**Parameters:**
- `obj: unknown`
- `class_: (args: any[]) => T`
**Returns:** `obj is T`

### `isSymbolBoring`
```ts
isSymbolBoring(s: symbol): boolean
```
**Parameters:**
- `s: symbol`
**Returns:** `boolean`

### `symbolRepr`
```ts
symbolRepr(sym: symbol): string
```
**Parameters:**
- `sym: symbol`
**Returns:** `string`

### `unboundMethod`
The function a bound-method wrapper wraps, or the value itself.
```ts
unboundMethod(value: any): any
```
**Parameters:**
- `value: any`
**Returns:** `any`

### `identifierRepr`
An identifier as written: a name as-is, a symbol in symbol syntax.
```ts
identifierRepr(x: Identifier): string
```
**Parameters:**
- `x: Identifier`
**Returns:** `string`

### `identifierNameHelper`
```ts
identifierNameHelper(x: Identifier | undefined, addSpace: string): string
```
**Parameters:**
- `x: Identifier | undefined`
- `addSpace: string` — default: `" "`
**Returns:** `string`

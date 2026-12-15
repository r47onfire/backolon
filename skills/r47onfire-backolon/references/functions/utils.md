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

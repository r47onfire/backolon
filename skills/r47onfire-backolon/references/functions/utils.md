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
objectEntries<T>(x: Record<Identifier, T>): [Identifier, T][]
```
**Parameters:**
- `x: Record<Identifier, T>`
**Returns:** `[Identifier, T][]`

### `objectValues`
Like `Object.values(x)` but includes values of own symbol properties as well
(it uses `Reflect.ownKeys()`)
```ts
objectValues<T>(x: Record<Identifier, T>): T[]
```
**Parameters:**
- `x: Record<Identifier, T>`
**Returns:** `T[]`

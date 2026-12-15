# Classes

## obj

### `EllipsisType`
A value with no truth value: testing it is an error.
*extends `NoTruthValue`*
```ts
constructor(): EllipsisType
```
**Properties:**
- `errorKey: "backolon.eval.ellipsis_truthiness"`
- `__boring__: boolean` — True if the object is "boring" and should not be tracked for datum labels
by `repr()`. Either a plain boolean, or a zero-argument method returning
one, for types where boringness depends on the instance (interned symbols
are boring, uninterned ones are not). The default on Object.prototype is
false, so values are not considered boring until they explicitly opt in.
**Methods:**
- `__bool__(ctx: Context): TaskGen<boolean>`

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
- `__boring__: boolean` — True if the object is "boring" and should not be tracked for datum
labels.
**Methods:**
- `__bool__(ctx: Context): TaskGen<boolean>`

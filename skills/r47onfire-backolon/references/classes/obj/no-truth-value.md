# Classes

## obj

### `NoTruthValue`
A value with no truth value: testing it is an error.
*implements `Boring`*
```ts
constructor(): NoTruthValue
```
**Properties:**
- `errorKey: keyof BackolonErrorArgs`
- `__boring__: boolean` — True if the object is "boring" and should not be tracked for datum
labels.
**Methods:**
- `__bool__(ctx: Context): TaskGen<boolean>`

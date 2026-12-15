# Classes

## obj

### `CallableClass`
Callable hack from https://stackoverflow.com/a/78553691. Subclasses of this
are actually functions, so `typeof instance === "function"`.
*extends `(Anonymous class)<this>`*
```ts
constructor(): CallableClass
```
**Methods:**
- `__invoke(args: any[]): any` — Called when the object is invoked as a function (i.e. `this(...)`)
- `__construct(args: any[]): any` — Called when the object is invoked as a class constructor (i.e. `new
this(...)`)

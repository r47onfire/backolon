# Classes

## obj

### `NativelyCallable`
Base class for anything that can be called natively. It implements
SIGNATURE.

NOTE: This is a subclass of CallableClass so `typeof someCallable ===
"function"`.
*extends `CallableClass`*
*implements `Documented`*
```ts
constructor<P, R>(signature: P, doc?: string): NativelyCallable<P, R>
```
**Properties:**
- `name: string` (optional)
- `__doc__: string | undefined`
- `[SIGNATURE]: P`
**Methods:**
- `run(ctx: Context, thisArg: any, realArgs: Tuple<any, SignatureToParameters<P>["length"]>): TaskGen<R>`
- `__invoke(args: any[]): any` — Called when the object is invoked as a function (i.e. `this(...)`)
- `__construct(args: any[]): any` — Called when the object is invoked as a class constructor (i.e. `new
this(...)`)

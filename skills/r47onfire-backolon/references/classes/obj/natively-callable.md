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
- `__doc__: string | undefined`
- `__set_name__: Builtin<Signature<["arg"], never, [], never>, void>` — Assignment names a callable, like a Lambda or a class: the first
name it is assigned under sticks.
- `[SIGNATURE]: P`
**Methods:**
- `run(ctx: Context, thisArg: any, realArgs: Tuple<any, SignatureToParameters<P>["length"]>): TaskGen<R>`
- `__invoke(args: any[]): any` — Called when the object is invoked as a function (i.e. `this(...)`)
- `__construct(args: any[]): any` — Called when the object is invoked as a class constructor (i.e. `new
this(...)`)

# Classes

## runtime

### `Lambda`
A Backolon function implemented as a body form and the signature its `fn`
declared, closed over the environment it was defined in.

A Lambda is a NativelyCallable, so `typeof lambda === "function"`.
*extends `NativelyCallable<Signature, any>`*
*implements `Nameable`, `HasRepr`*
```ts
constructor(body: CSTNode<any>, closureEnv: Env, vm: BackolonVM, signature: Signature, doc?: string): Lambda
```
**Properties:**
- `__name__: string | undefined`
- `body: CSTNode<any>` — The form the lambda evaluates per invocation.
- `closureEnv: Env` — The environment the lambda was defined in.
- `vm: BackolonVM` — The VM the lambda was defined on; enables Javascript-&gt;Backolon
calling.
- `__set_name__: Builtin<Signature<["arg"], never, [], never>, void>`
- `__repr__: Builtin<Signature<[], never, [], never>, string>` — The unambiguous form of the value, as `repr()` returns it. Container
implementations format their elements by calling `repr()` back, so shared
and cyclic structure gets datum labels.
- `name: string` (optional)
- `__doc__: string | undefined`
- `[SIGNATURE]: Signature`
**Methods:**
- `internal(): this`
- `run(ctx: Context, thisArg: any, realArgs: any[]): TaskGen<any>`
- `__invoke(args: any[]): any` — Javascript calling into Backolon: run the invocation to completion.
- `__construct(args: any[]): any` — Called when the object is invoked as a class constructor (i.e. `new
this(...)`)

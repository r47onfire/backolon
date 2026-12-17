# Classes

## runtime

### `Lambda`
Base class for anything that can be called natively. It implements
SIGNATURE.

NOTE: This is a subclass of CallableClass so `typeof someCallable ===
"function"`.
*extends `NativelyCallable<Signature, any>`*
*implements `Nameable`, `HasRepr`*
```ts
constructor(body: CSTNode<any>, closureEnv: Env, vm: BackolonVM, signature: Signature, doc?: string, destructurePattern?: (ctx: Context, pattern: CSTNode<any>, value: any) => TaskGen<any>): Lambda
```
**Properties:**
- `__name__: string | undefined`
- `body: CSTNode<any>` — The form the lambda evaluates per invocation.
- `closureEnv: Env` — The environment the lambda was defined in.
- `vm: BackolonVM` — The VM the lambda was defined on; enables Javascript-&gt;Backolon
calling.
- `destructurePattern: (ctx: Context, pattern: CSTNode<any>, value: any) => TaskGen<any>` (optional) — Distributes an argument into a parameter's destructuring pattern (see
SignatureParam.pattern) in the invocation scope. Injected by
the `fn` form to prevent circular import problems.
- `__set_name__: Builtin<Signature<["arg"], never, [], never>, void>` — Assignment names a callable, like a Lambda or a class: the first
name it is assigned under sticks.
- `[IS_INTERNAL]: boolean`
- `__doc__: string | undefined`
- `[SIGNATURE]: Signature`
**Methods:**
- `internal(): this`
- `run(ctx: Context, thisArg: any, realArgs: any[]): TaskGen<any>`
- `__invoke(args: any[]): any` — Javascript calling into Backolon: run the invocation to completion.
- `__construct(args: any[]): any` — Called when the object is invoked as a class constructor (i.e. `new
this(...)`)

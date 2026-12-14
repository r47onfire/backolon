# Classes

## runtime

### `Block`
Wraps one or more unevaluated forms as a block: a callable that evaluates
them in order, in the environment they were written in, and returns the last
one's value.
*extends `NativelyCallable<typeof BLOCK_SIG, any>`*
```ts
constructor(forms: CSTNode<any>[], env: Env, doc?: string): Block
```
**Properties:**
- `forms: CSTNode<any>[]`
- `env: Env`
- `__str__: Builtin<Signature<[], never, [], never>, string>`
- `name: string` (optional)
- `__doc__: string | undefined`
- `[SIGNATURE]: Signature`
**Methods:**
- `run(ctx: Context, _: any, __namedParameters: [any[]]): TaskGen<any>`
- `toString(): string` — Returns a string representation of an object.
- `__invoke(args: any[]): any` — Called when the object is invoked as a function (i.e. `this(...)`)
- `__construct(args: any[]): any` — Called when the object is invoked as a class constructor (i.e. `new
this(...)`)

# Classes

## runtime

### `GeneratorLambda`
A generator function: a Lambda whose call does not run the body, but
captures the would-be invocation as a parked generator and returns it as a
BackolonGenerator. Made by the `gen` builtin from an ordinary fn,
keeping its body, closure, signature, and docstring.

`__iter__` calls it with no arguments, so `for x = genFn do ... end` works
when the generator takes no parameters.
*extends `Lambda`*
```ts
constructor(body: CSTNode<any>, closureEnv: Env, vm: BackolonVM, signature: Signature, doc?: string): GeneratorLambda
```
**Properties:**
- `__iter__: Builtin<Signature<[], never, [], never>, BackolonGenerator>`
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
- `fromLambda(lambda: Lambda): GeneratorLambda`
- `run(ctx: Context, thisArg: any, realArgs: any[]): TaskGen<BackolonGenerator>`
- `internal(): this`
- `__invoke(args: any[]): any` — Javascript calling into Backolon: run the invocation to completion.
- `__construct(args: any[]): any` — Called when the object is invoked as a class constructor (i.e. `new
this(...)`)

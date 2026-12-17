# Classes

## obj

### `Builtin`
A Javascript function wrapped up as a Callable, together with the signature
its calls are bound and evaluated against.
*extends `NativelyCallable<P, R>`*
*implements `HasRepr`*
```ts
constructor<P, R>(func: BuiltinFunc<P, R>, signature: P, doc?: string): Builtin<P, R>
```
**Properties:**
- `func: BuiltinFunc<P, R>`
- `__repr__: Builtin<Signature<[], never, [], never>, string>` — The unambiguous form of the value, as `repr()` returns it. Container
implementations format their elements by calling `repr()` back, so shared
and cyclic structure gets datum labels.
- `[IS_INTERNAL]: boolean`
- `__doc__: string | undefined`
- `__set_name__: Builtin<Signature<["arg"], never, [], never>, void>` — Assignment names a callable, like a Lambda or a class: the first
name it is assigned under sticks.
- `[SIGNATURE]: P`
**Methods:**
- `internal(): this` — Mark this builtin as plumbing rather than a real function, which hides it
from tracebacks.
- `run(ctx: Context, thisArg: any, realArgs: Tuple<any, SignatureToParameters<P>["length"]>): TaskGen<R>`
- `__invoke(args: any[]): any` — Called when the object is invoked as a function (i.e. `this(...)`)
- `__construct(args: any[]): any` — Called when the object is invoked as a class constructor (i.e. `new
this(...)`)

# Functions

## runtime

### `chargeAllocation`
Tell audit hooks about a large allocation before it happens, so a host (the
fuzzer harness) can bound total memory. Small allocations are not reported:
they cannot OOM anything between loop_check audits, and reporting them would
tax every program. The size is an estimate.
```ts
chargeAllocation(ctx: any, bytes: number): void
```
**Parameters:**
- `ctx: any`
- `bytes: number`

### `makeValueForm`
A synthetic form (type `value`) that evaluates to a fixed value: how the
result of an unquote is embedded in a template's form.
```ts
makeValueForm(span: Span, value: any): CSTNode<any>
```
**Parameters:**
- `span: Span`
- `value: any`
**Returns:** `CSTNode<any>`

### `formValue`
The value a synthetic `value` form stands for.
```ts
formValue(node: CSTNode<any>): any
```
**Parameters:**
- `node: CSTNode<any>`
**Returns:** `any`

### `showForm`
TODO: reconstruct this from the grammar.
```ts
showForm(node: CSTNode<any>): string
```
**Parameters:**
- `node: CSTNode<any>`
**Returns:** `string`

### `callValue`
```ts
callValue<P, R>(ctx: Context, f: Callable<P, R> | undefined, thisArg: any, args: readonly CSTNode<any>[], computed?: false, tail?: boolean): TaskGen<R>
```
**Parameters:**
- `ctx: Context`
- `f: Callable<P, R> | undefined`
- `thisArg: any`
- `args: readonly CSTNode<any>[]`
- `computed: false` (optional)
- `tail: boolean` (optional)
**Returns:** `TaskGen<R>`
**Overloads:**
```ts
callValue<P, R>(ctx: Context, f: Callable<P, R> | undefined, thisArg: any, args: readonly any[], computed: true, tail?: boolean): TaskGen<R>
```

### `constructValue`
Construct an instance of a value: the construction counterpart of
callValue. Construction is a call to the value's `__new__` with the
value itself as `this` (see ConstructibleObject); the arguments bind
against `__new__`'s signature, not the value's own, so a constructible need
not be callable at all.
```ts
constructValue<P, R>(ctx: Context, f: Callable<P, R> | ConstructibleObject<P, R> | undefined, args: readonly CSTNode<any>[], computed?: false, tail?: boolean): TaskGen<R>
```
**Parameters:**
- `ctx: Context`
- `f: Callable<P, R> | ConstructibleObject<P, R> | undefined`
- `args: readonly CSTNode<any>[]`
- `computed: false` (optional)
- `tail: boolean` (optional)
**Returns:** `TaskGen<R>`
**Overloads:**
```ts
constructValue<P, R>(ctx: Context, f: Callable<P, R> | ConstructibleObject<P, R> | undefined, args: readonly any[], computed: true, tail?: boolean): TaskGen<R>
```

### `toNativeCallable`
Determine a callable's implementation by following the `__call__` chain down
to the native implementation at the bottom (a NativelyCallable).
Everything callable bottoms out at such an implementation, and the bottom is
the one place that knows how the call is bound; layers in between declare
nothing.
```ts
toNativeCallable<P>(ctx: Context, callee: Callable<P, any>, thisArg: any): TaskGen<[NativelyCallable<P, unknown>, unknown, P]>
```
**Parameters:**
- `ctx: Context`
- `callee: Callable<P, any>`
- `thisArg: any`
**Returns:** `TaskGen<[NativelyCallable<P, unknown>, unknown, P]>`

### `resolveNativeCallable`
Resolve a callable synchronously to the native implementation at the bottom
of its `__call__` chain, with the `this` that implementation runs with (the
layer above it, or `thisArg` when the callee is already native). Returns the
error a call would raise instead when the chain cycles or bottoms out at
something not callable.
```ts
resolveNativeCallable(callee: unknown, thisArg: unknown): { native: NativelyCallable<any, unknown>; parent: unknown } | { error: BTypeError }
```
**Parameters:**
- `callee: unknown`
- `thisArg: unknown`
**Returns:** `{ native: NativelyCallable<any, unknown>; parent: unknown } | { error: BTypeError }`

### `doargs`
Bind a call's given arguments against the callee's signature and return the
bound values in signature order, together with the argument forms each
parameter was bound from (see ArgForms; null for a computed call), so
a callee can find an argument's location through Context.argForms.
Given arguments are processed one by one according to their parameter's kind;
defaults fill whatever is left.
```ts
doargs<P>(ctx: Context, sig: P, args: readonly CSTNode<any>[], computed?: false): TaskGen<[any[], ArgForms | null]>
```
**Parameters:**
- `ctx: Context`
- `sig: P`
- `args: readonly CSTNode<any>[]`
- `computed: false` (optional)
**Returns:** `TaskGen<[any[], ArgForms | null]>`
**See:** Signature
**Overloads:**
```ts
doargs<P>(ctx: Context, sig: P, args: readonly any[], computed: true): TaskGen<[any[], ArgForms | null]>
```

### `bareNameOf`
The key a `kw` left-hand side denotes without evaluating anything: a bare
name is the key itself, as a string. Anything else -- `:name`, `` `name ``,
an integer, a parenthesized expression -- is a computed key and is evaluated
like any expression (so the symbol forms make their symbol in the one place
that knows how, their own run handler), then turned into an identifier by
identifierKey.
```ts
bareNameOf(form: CSTNode<any>): string | undefined
```
**Parameters:**
- `form: CSTNode<any>`
**Returns:** `string | undefined`

### `gensym`
Returns a new unique symbol with a unique number description (to
differentiate it in printouts).
```ts
gensym(s: string): symbol
```
**Parameters:**
- `s: string` — default: `"$gensym"`
**Returns:** `symbol`

### `exitControl`
Call a non-local exit function (`return`/`break`/`continue`): while its
extent is alive, throw its signal; once the function call or loop it belongs
to has finished, it is a catchable runtime error at the call site instead --
these are not first-class continuations. A handler that resumes makes the
exit call return the resume value.
```ts
exitControl(ctx: Context, token: ControlToken, makeSignal: () => Signal): TaskGen<any>
```
**Parameters:**
- `ctx: Context`
- `token: ControlToken`
- `makeSignal: () => Signal`
**Returns:** `TaskGen<any>`

### `handleError`
Throws an error into Backolon code, without unwinding the call stack, so that
error handlers can decide what happens: a `try` handler block that calls its
injected `resume(value)` resumes the error site with that value; a block that
finishes any other way has handled the error, and the `try` completes with
the block's value instead.

If nothing handles the error, _then_ the error is thrown as a Javascript
error.
```ts
handleError(ctx: Context, error: BaseBackolonError): TaskGen<any>
```
**Parameters:**
- `ctx: Context`
- `error: BaseBackolonError`
**Returns:** `TaskGen<any>`

### `runThrownHandler`
Run a `try` handler for an error that reached the `try` as a thrown
Javascript error rather than through `handleError`. Since the Javascript
error has already unwound the stack, the injected `resume` just throws an
error of its own.
```ts
runThrownHandler(ctx: Context, entry: TryCatchHandler, error: BaseBackolonError): TaskGen<any>
```
**Parameters:**
- `ctx: Context`
- `entry: TryCatchHandler`
- `error: BaseBackolonError`
**Returns:** `TaskGen<any>`

### `upgradeError`
Upgrade a foreign throw -- a raw Javascript error out of a host function, a
builtin, or an audit hook -- to a `backolon.eval.panic` error. Backolon
errors pass through unchanged, and so do the internal control-flow
Signals, which are not actually errors.
```ts
upgradeError(e: unknown): BaseBackolonError<keyof BackolonErrorArgs> | Signal
```
**Parameters:**
- `e: unknown`
**Returns:** `BaseBackolonError<keyof BackolonErrorArgs> | Signal`

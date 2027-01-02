# Functions

## obj

### `oneArg`
A signature of one required parameter with the given name.
```ts
oneArg<N>(name: N): Signature<[N], never, [], never>
```
**Parameters:**
- `name: N`
**Returns:** `Signature<[N], never, [], never>`

### `twoArgs`
A signature of two required parameters with the given names.
```ts
twoArgs<A, B>(a: A, b: B): Signature<[A, B], never, [], never>
```
**Parameters:**
- `a: A`
- `b: B`
**Returns:** `Signature<[A, B], never, [], never>`

### `oneOptArg`
A signature of one optional parameter with the given name.
```ts
oneOptArg<N>(name: N): Signature<[N], never, [], never>
```
**Parameters:**
- `name: N`
**Returns:** `Signature<[N], never, [], never>`

### `restArgs`
A signature collecting every argument into one rest parameter.
```ts
restArgs<N>(name: N): Signature<[], N, [], never>
```
**Parameters:**
- `name: N`
**Returns:** `Signature<[], N, [], never>`

### `isJSClass`
Whether a value is a Javascript class (not a Backolon class).
```ts
isJSClass(value: unknown): boolean
```
**Parameters:**
- `value: unknown`
**Returns:** `boolean`

### `isNativeConstructor`
Whether a value is a native constructor that cannot be called without `new`
(URL, Map, Promise, ...), as opposed to a Javascript class (see
isJSClass) or a callable native (see CALLABLE_NATIVES). There is no
direct way to ask an engine this without calling the function, so this is a
heuristic: native code plus a prototype object. Bound constructors and Proxy
have no prototype and slip through; the call site converts their engine
TypeErrors by message instead.
```ts
isNativeConstructor(value: unknown): boolean
```
**Parameters:**
- `value: unknown`
**Returns:** `boolean`

### `isPlainJSFunction`
Whether a value is a plain Javascript function: not a Backolon callable
(Lambda/Builtin), not a class (Javascript or Backolon -- a Backolon class
carries its own `__call__`), and not a callable object. Plain functions are
the ones attribute access binds to their receiver, monkey-style, and calls
apply directly instead of going through the `__call__` chain.
```ts
isPlainJSFunction(value: unknown): value is Function
```
**Parameters:**
- `value: unknown`
**Returns:** `value is Function`

### `bool`
```ts
bool(ctx: Context, value: any): TaskGen<boolean>
```
**Parameters:**
- `ctx: Context`
- `value: any`
**Returns:** `TaskGen<boolean>`

### `length`
```ts
length(ctx: Context, value: any): TaskGen<number>
```
**Parameters:**
- `ctx: Context`
- `value: any`
**Returns:** `TaskGen<number>`

### `str`
The string form of a value: its `__str__`, as string interpolation uses. The
default `__str__` is the host conversion, so numbers, booleans, null and
plain objects stringify as Javascript would; a value with its own `__str__`
decides for itself. A `__str__` that returns a non-string is host-converted
in turn, so returning a number or symbol works, but returning an object does
not (you'll just get the infamous "[object Object]").
```ts
str(ctx: Context, value: any): TaskGen<string>
```
**Parameters:**
- `ctx: Context`
- `value: any`
**Returns:** `TaskGen<string>`

### `identifierKey`
The identifier a computed key stands for where only a string or symbol key
can go (a plain-object entry, a keyword argument): a string or symbol is
itself, anything else is `__str__`ified -- so a number keys by its digits and
an object by its `__str__` form, not Javascript's `[object Object]` unless
that is what its `__str__` says.
```ts
identifierKey(ctx: Context, key: any): TaskGen<Identifier>
```
**Parameters:**
- `ctx: Context`
- `key: any`
**Returns:** `TaskGen<Identifier>`

### `runBinaryMethod`
Runs a binary method handler on the two left and right objects, by first
trying `left.__op__(right)` and then `right.__rop__(left)` and throwing if
neither exists or returns a valid value.
```ts
runBinaryMethod(ctx: Context, op: string, left: any, right: any): Generator<PromiseLike<any> | Yielded, any, any>
```
**Parameters:**
- `ctx: Context`
- `op: string`
- `left: any`
- `right: any`
**Returns:** `Generator<PromiseLike<any> | Yielded, any, any>`

### `compare`
Runs a comparison: `left &lt;op&gt; right`.

A comparison's reflected form is the mirrored method on the right operand
(`__gt__` for `__lt__`, `__eq__` for itself), and it goes first when the
right operand's type is a subclass of the left's.
```ts
compare(ctx: Context, left: any, right: any, op: ComparisonOp): TaskGen<boolean>
```
**Parameters:**
- `ctx: Context`
- `left: any`
- `right: any`
- `op: ComparisonOp`
**Returns:** `TaskGen<boolean>`

### `nodeToRef`
Evaluate a target form and return the reference it denotes: the form is
evaluated whitelisting every wrapper, and the result must denote a reference
(see Ref). Anything else is not an assignment target.
```ts
nodeToRef(ctx: Context, targetNode: CSTNode<any>): TaskGen<Ref>
```
**Parameters:**
- `ctx: Context`
- `targetNode: CSTNode<any>`
**Returns:** `TaskGen<Ref>`

### `directAssign`
Assign the right-hand side form to a target form: evaluate the target,
convert it to a Ref, and then set it.
```ts
directAssign(ctx: Context, targetNode: CSTNode<any>, valueNode: CSTNode<any>): TaskGen<any>
```
**Parameters:**
- `ctx: Context`
- `targetNode: CSTNode<any>`
- `valueNode: CSTNode<any>`
**Returns:** `TaskGen<any>` — The assigned value.

### `deleteRef`
Delete the location a target form denotes: evaluate the target, convert it to
a Ref, and delete through the reference's `__del__`.
```ts
deleteRef(ctx: Context, targetNode: CSTNode<any>): TaskGen<void>
```
**Parameters:**
- `ctx: Context`
- `targetNode: CSTNode<any>`
**Returns:** `TaskGen<void>`

### `isWrapper`
Whether a value is a wrapper: it carries both a **tag** property and an
**unwrap**. The tag is a plain property, never computed, so probing a value
for wrapper-ness does not run code.
```ts
isWrapper(x: unknown): x is Wrapper
```
**Parameters:**
- `x: unknown`
**Returns:** `x is Wrapper`

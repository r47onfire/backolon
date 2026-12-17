# Functions

## runtime/builtins

### `destructure`
Distribute an already-evaluated value into an assignment target.

If the target's grammar entry has a `destructure` hook, the hook decides how
the value's parts correspond to the target's subpatterns (a collection
pattern, say), recursing into this function for each subpattern. A target
with no hook is a single location: it is resolved to a reference and the
whole value is written through it.
```ts
destructure(ctx: Context, assignmentTarget: CSTNode<any>, assignedValue: any, create: boolean): TaskGen<any>
```
**Parameters:**
- `ctx: Context` — The context the assignment is occurring in; new variables are
  declared in its environment (if `create` is true).
- `assignmentTarget: CSTNode<any>` — The CST node of the expression being assigned.
- `assignedValue: any` — The value to assign.
- `create: boolean` — True if this is a declaration (i.e. the `let` keyword), which
  declares name leaves in `env` instead of writing through them.
**Returns:** `TaskGen<any>`

### `captureTarget`
Resolve an assignment target into a CapturedTarget, evaluating the
target's parts exactly once: the mirror image of destructure. If the
target's grammar entry has a `capture` hook, the hook assembles the tree from
its subpatterns' captures; any other target is a single location, resolved to
its reference.
```ts
captureTarget(ctx: Context, assignmentTarget: CSTNode<any>): TaskGen<CapturedTarget>
```
**Parameters:**
- `ctx: Context`
- `assignmentTarget: CSTNode<any>`
**Returns:** `TaskGen<CapturedTarget>`

### `readCaptured`
Read a captured target's current value, shaped like the target.
```ts
readCaptured(ctx: Context, captured: CapturedTarget): TaskGen<any>
```
**Parameters:**
- `ctx: Context`
- `captured: CapturedTarget`
**Returns:** `TaskGen<any>`

### `writeCaptured`
Write an already-evaluated value through a captured target, distributing it
over the tree the way destructure distributes over a pattern.
```ts
writeCaptured(ctx: Context, captured: CapturedTarget, value: any): TaskGen<void>
```
**Parameters:**
- `ctx: Context`
- `captured: CapturedTarget`
- `value: any`
**Returns:** `TaskGen<void>`

### `assignOrDestructure`
Assign a right-hand side form to a target form (a plain assignment, in either
direction). This is the one place the two assignment mechanisms meet: a
target whose grammar entry has a `destructure` hook is a composite pattern,
so the value is evaluated and distributed into it; any other target is a
single location, assigned through its reference's `__set__`, which receives
the value form unevaluated.
```ts
assignOrDestructure(ctx: Context, targetNode: CSTNode<any>, valueNode: CSTNode<any>): TaskGen<any>
```
**Parameters:**
- `ctx: Context`
- `targetNode: CSTNode<any>`
- `valueNode: CSTNode<any>`
**Returns:** `TaskGen<any>`

### `stringValue`
The run implementation shared by both string forms: the parts, each evaluated
to the string it stands for, concatenated. The result is cached when every
part is pure -- a string with an interpolation in it is not, so it is
recomputed, and its interpolations re-evaluated, every time it is evaluated.
```ts
stringValue(ctx: Context, node: CSTNode<any>): TaskGen<string>
```
**Parameters:**
- `ctx: Context`
- `node: CSTNode<any>`
**Returns:** `TaskGen<string>`

### `numberValue`
The run implementation for `number`: the value of its one part, cached the
same way as a string's -- every number part is pure, so a number literal is a
constant.
```ts
numberValue(ctx: Context, node: CSTNode<any>): TaskGen<number | bigint>
```
**Parameters:**
- `ctx: Context`
- `node: CSTNode<any>`
**Returns:** `TaskGen<number | bigint>`

### `lambdaDocstring`
The docstring of a lambda body, Python-style: if the body's first statement
is a literal string with no interpolations, it is evaluated (it is pure, so
this has no effect beyond producing the string) and becomes the lambda's
docstring. The string is not removed from the body.
```ts
lambdaDocstring(ctx: Context, body: CSTNode<any>): TaskGen<string | undefined>
```
**Parameters:**
- `ctx: Context`
- `body: CSTNode<any>`
**Returns:** `TaskGen<string | undefined>`

### `makeFormFunc`
Build a run handler from its implementation. The implementation receives the
form as a CSTNode; the call machinery delivers arguments as unknown values,
so the narrowing to a node happens here, once.
```ts
makeFormFunc(impl: (ctx: Context, node: CSTNode<any>) => TaskGen<any>): Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined
```
**Parameters:**
- `impl: (ctx: Context, node: CSTNode<any>) => TaskGen<any>`
**Returns:** `Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined`

### `leafText`
The text a leaf form wraps: a name's identifier, a number's digits, a string
part's characters. Some forms wrap the leaf in further single-child forms (a
`number` wraps its `dec`, which wraps the digits), so this descends the
first-child chain to the first node that carries text.
```ts
leafText(node: CSTNode<any>): string
```
**Parameters:**
- `node: CSTNode<any>`
**Returns:** `string`

### `allPartsPure`
Whether every part (recursively) of `node` is marked pure in the grammar.
```ts
allPartsPure(ctx: Context, node: CSTNode<any>): boolean
```
**Parameters:**
- `ctx: Context`
- `node: CSTNode<any>`
**Returns:** `boolean`

### `integerLiteral`
Run implementation for hex/bin literals. The cut after 0x/0b means a missing
digit run error-recovers, so if such a child exist then just run it like
usual (which throws the error).
```ts
integerLiteral(base: number): Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined
```
**Parameters:**
- `base: number`
**Returns:** `Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined`

### `integerValue`
The exact value of an integer literal's digits in the given base.
```ts
integerValue(digits: string, base: number): number | bigint
```
**Parameters:**
- `digits: string`
- `base: number`
**Returns:** `number | bigint`

### `decimalValue`
The value of a decimal literal: computed exactly, like an integer, when the
literal's exact value is an integer in range; the nearest double otherwise.
```ts
decimalValue(text: string): number | bigint
```
**Parameters:**
- `text: string`
**Returns:** `number | bigint`

### `makeDestructureFunc`
Build a destructure handler from its implementation, the way
makeFormFunc builds a run handler.
```ts
makeDestructureFunc(impl: DestructureImpl): Callable<Signature<["node", "value", "create"], never, [], never>, any> | undefined
```
**Parameters:**
- `impl: DestructureImpl`
**Returns:** `Callable<Signature<["node", "value", "create"], never, [], never>, any> | undefined`

### `makeCaptureFunc`
Build a capture handler from its implementation, the way
makeDestructureFunc builds a destructure handler.
```ts
makeCaptureFunc(impl: CaptureImpl): Callable<Signature<["node"], never, [], never>, any> | undefined
```
**Parameters:**
- `impl: CaptureImpl`
**Returns:** `Callable<Signature<["node"], never, [], never>, any> | undefined`

### `makeAugmentedAssignment`
A ready run handler for an assignment operator node.
```ts
makeAugmentedAssignment(op: string): Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined
```
**Parameters:**
- `op: string`
**Returns:** `Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined`

### `makeBinaryMethod`
A ready run handler for a binary operator node.
```ts
makeBinaryMethod(op: string): Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined
```
**Parameters:**
- `op: string`
**Returns:** `Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined`

### `makeLogicalMethod`
A ready run handler for a logical operator node.
```ts
makeLogicalMethod(isAnd: boolean): Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined
```
**Parameters:**
- `isAnd: boolean`
**Returns:** `Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined`

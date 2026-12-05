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
destructure(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, assignmentTarget: CSTNode<any>, assignedValue: any, create: boolean): TaskGen<any>
```
**Parameters:**
- `task: Task`
- `env: Env` — The environment the assignment is occurring in, in which new
  variables should be declared (if `create` is true).
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
- `assignmentTarget: CSTNode<any>` — The CST node of the expression being assigned.
- `assignedValue: any` — The value to assign.
- `create: boolean` — True if this is a declaration (i.e. the `let` keyword), which
  declares name leaves in `env` instead of writing through them.
**Returns:** `TaskGen<any>`

### `assignOrDestructure`
Assign a right-hand side form to a target form (a plain assignment, in either
direction). This is the one place the two assignment mechanisms meet: a
target whose grammar entry has a `destructure` hook is a composite pattern,
so the value is evaluated and distributed into it; any other target is a
single location, assigned through its reference's `__set__`, which receives
the value form unevaluated.
```ts
assignOrDestructure(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, targetNode: CSTNode<any>, valueNode: CSTNode<any>): TaskGen<any>
```
**Parameters:**
- `task: Task`
- `env: Env`
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
- `targetNode: CSTNode<any>`
- `valueNode: CSTNode<any>`
**Returns:** `TaskGen<any>`

### `makeFormFunc`
Build a run handler from its implementation. The implementation receives the
form as a CSTNode; the call machinery delivers arguments as unknown values,
so the narrowing to a node happens here, once.
```ts
makeFormFunc(impl: (task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, node: CSTNode<any>) => TaskGen<any>): Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined
```
**Parameters:**
- `impl: (task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, node: CSTNode<any>) => TaskGen<any>`
**Returns:** `Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined`

### `leafText`
The text a leaf form wraps: a name's identifier, a number's digits, a string
part's characters -- always the leaf's one text child.
```ts
leafText(__namedParameters: CSTNode<any>): string
```
**Parameters:**
- `__namedParameters: CSTNode<any>`
**Returns:** `string`

### `allPartsPure`
Whether every part of `node` is marked pure in the grammar.
```ts
allPartsPure(task: Task, node: CSTNode<any>): boolean
```
**Parameters:**
- `task: Task`
- `node: CSTNode<any>`
**Returns:** `boolean`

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

### `stringValue`
The run implementation shared by both string forms: the parts, each evaluated
to the string it stands for, concatenated. The result is cached when every
part is pure -- a string with an interpolation in it is not, so it is
recomputed, and its interpolations re-evaluated, every time it is evaluated.
```ts
stringValue(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, node: CSTNode<any>): TaskGen<string>
```
**Parameters:**
- `task: Task`
- `env: Env`
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
- `node: CSTNode<any>`
**Returns:** `TaskGen<string>`

### `numberValue`
The run implementation for `number`: the value of its one part, cached the
same way as a string's -- every number part is pure, so a number literal is a
constant.
```ts
numberValue(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, node: CSTNode<any>): TaskGen<number | bigint>
```
**Parameters:**
- `task: Task`
- `env: Env`
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
- `node: CSTNode<any>`
**Returns:** `TaskGen<number | bigint>`

### `makeDestructureFunc`
Build a destructure handler from its implementation, the way
makeFormFunc builds a run handler.
```ts
makeDestructureFunc(impl: DestructureImpl): Callable<Signature<["node", "value", "create"], never, [], never>, any> | undefined
```
**Parameters:**
- `impl: DestructureImpl`
**Returns:** `Callable<Signature<["node", "value", "create"], never, [], never>, any> | undefined`

### `makeAugmentedAssignment`
A ready run handler for an assignment operator node.
```ts
makeAugmentedAssignment(op: string): Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined
```
**Parameters:**
- `op: string`
**Returns:** `Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined`

# Functions

## obj

### `bool`
```ts
bool(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, value: any): TaskGen<boolean>
```
**Parameters:**
- `task: Task`
- `env: Env`
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
- `value: any`
**Returns:** `TaskGen<boolean>`

### `runBinaryMethod`
Runs a binary method handler on the two left and right objects, by first
trying `left.__op__(right)` and then `right.__rop__(left)` and throwing if
neither exists or returns a valid value.
```ts
runBinaryMethod(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, op: string, left: any, right: any): Generator<PromiseLike<any>, unknown, any>
```
**Parameters:**
- `task: Task`
- `env: Env`
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
- `op: string`
- `left: any`
- `right: any`
**Returns:** `Generator<PromiseLike<any>, unknown, any>`

### `compare`
Runs a comparison: `left &lt;op&gt; right`.

A comparison's reflected form is the mirrored method on the right operand
(`__gt__` for `__lt__`, `__eq__` for itself), and it goes first when the
right operand's type is a subclass of the left's.
```ts
compare(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, left: any, right: any, op: ComparisonOp): TaskGen<boolean>
```
**Parameters:**
- `task: Task`
- `env: Env`
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
- `left: any`
- `right: any`
- `op: ComparisonOp`
**Returns:** `TaskGen<boolean>`

### `nodeToRef`
Evaluate a target form and return the reference it denotes: the form is
evaluated whitelisting every wrapper, and the result must denote a reference
(see Ref). Anything else is not an assignment target.
```ts
nodeToRef(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, targetNode: CSTNode<any>): TaskGen<Ref>
```
**Parameters:**
- `task: Task`
- `env: Env`
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
- `targetNode: CSTNode<any>`
**Returns:** `TaskGen<Ref>`

### `directAssign`
Assign the right-hand side form to a target form: evaluate the target,
convert it to a Ref, and then set it.
```ts
directAssign(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, targetNode: CSTNode<any>, valueNode: CSTNode<any>): TaskGen<any>
```
**Parameters:**
- `task: Task`
- `env: Env`
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
- `targetNode: CSTNode<any>`
- `valueNode: CSTNode<any>`
**Returns:** `TaskGen<any>` — The assigned value.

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

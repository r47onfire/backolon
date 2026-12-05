# Functions

## runtime

### `makeBlock`
Wrap one or more unevaluated forms as a block: a callable that evaluates them
in order, in the environment they were written in, and returns the last one's
value.
```ts
makeBlock(forms: CSTNode<any>[], closureEnv: Env): Builtin<Signature<[], "injected", [], never>, any>
```
**Parameters:**
- `forms: CSTNode<any>[]`
- `closureEnv: Env`
**Returns:** `Builtin<Signature<[], "injected", [], never>, any>`

### `callValue`
```ts
callValue<P, R>(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, f: Callable<P, R> | undefined, thisArg: any, args: CSTNode<any>[], computed?: false): TaskGen<R>
```
**Parameters:**
- `task: Task`
- `env: Env`
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
- `f: Callable<P, R> | undefined`
- `thisArg: any`
- `args: CSTNode<any>[]`
- `computed: false` (optional)
**Returns:** `TaskGen<R>`
**Overloads:**
```ts
callValue<P, R>(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, f: Callable<P, R> | undefined, thisArg: any, args: any[], computed: true): TaskGen<R>
```

### `toNativeCallable`
Determine a callable's implementation by following the `__call__` chain down
to the native implementation at the bottom (a NativelyCallable).
Everything callable bottoms out at such an implementation, and the bottom is
the one place that knows how the call is bound; layers in between declare
nothing.
```ts
toNativeCallable<P>(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, callee: Callable<P, any>, thisArg: any): TaskGen<[NativelyCallable<P, unknown>, unknown, P]>
```
**Parameters:**
- `task: Task`
- `env: Env`
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
- `callee: Callable<P, any>`
- `thisArg: any`
**Returns:** `TaskGen<[NativelyCallable<P, unknown>, unknown, P]>`

### `doargs`
Bind a call's given arguments against the callee's signature and return the
bound values in signature order. Given arguments are processed one by one
according to their parameter's kind; defaults fill whatever is left.
```ts
doargs<P>(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, sig: P, args: CSTNode<any>[], computed?: false): TaskGen<any[]>
```
**Parameters:**
- `task: Task`
- `env: Env`
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
- `sig: P`
- `args: CSTNode<any>[]`
- `computed: false` (optional)
**Returns:** `TaskGen<any[]>`
**See:** Signature
**Overloads:**
```ts
doargs<P>(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, sig: P, args: any[], computed: true): TaskGen<any[]>
```

### `gensym`
Returns a new unique symbol with a unique number description (to
differentiate it in printouts).
```ts
gensym(s: string): symbol
```
**Parameters:**
- `s: string` — default: `"$gensym"`
**Returns:** `symbol`

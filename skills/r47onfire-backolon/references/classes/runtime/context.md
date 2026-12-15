# Classes

## runtime

### `Context`
The Task being run, the Env it runs in, the traceback
accumulated so far, and the error handlers in force.

A context is immutable -- it is frozen on creation, and the operations that
conceptually extend it (Context.setEnv, Context.addTraceback,
Context.addHandler) return a new context and leave the original alone.
A context is therefore only ever extended at the points where its contents
actually change -- a new environment, a new stack entry, a new handler -- and
a context captured at one point of the evaluation describes that point
forever.
```ts
constructor(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, callSite: Span | null, argForms: ReadonlyMap<Identifier, CSTNode<any> | undefined> | null): Context
```
**Properties:**
- `task: Task`
- `env: Env`
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
- `callSite: Span | null` — Where the call currently being made was written, if known.
- `argForms: ReadonlyMap<Identifier, CSTNode<any> | undefined> | null` — The argument forms the current call's parameters were bound from, by
parameter name, for callees that need an argument's location (see
doargs). Null for a computed call, and a parameter filled from a
splat or a computed value has no entry.
**Methods:**
- `setEnv(env: Env): Context` — Change the execution environment
- `addTraceback(name: Identifier | undefined, location: Span, kind: StackEntryKind): Context` — Add a new traceback entry
- `withFunctionFrame(name: Identifier | undefined, location: Span, kind: StackEntryKind): Context` — Enter a function call: the `call` form's own control-flow frame, if it is
on top, is replaced by the function's frame at the call site, so a call
is one frame named for the callee rather than two.
- `setTraceback(tb: LinkedList<StackTreeNode>): Context`
- `withCallSite(callSite: Span): Context` — Record where the call being made was written
- `withArgForms(argForms: ReadonlyMap<Identifier, CSTNode<any>> | null): Context` — Record the argument forms the call being made was bound from
- `addHandler(handler: TryCatchHandler): Context` — Install a new error handler
- `setHandlers(handlers: LinkedList<TryCatchHandler>): Context` — Replace the error handlers

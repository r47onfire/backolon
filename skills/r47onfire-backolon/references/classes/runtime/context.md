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
constructor(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, callSite: Span | null): Context
```
**Properties:**
- `task: Task`
- `env: Env`
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
- `callSite: Span | null` — Where the call currently being made was written, if known.
**Methods:**
- `setEnv(env: Env): Context` — Change the execution environment
- `addTraceback(name: Identifier | undefined, location: Span, kind: StackEntryKind): Context` — Add a new traceback entry
- `setTraceback(tb: LinkedList<StackTreeNode>): Context`
- `withCallSite(callSite: Span): Context` — Record where the call being made was written
- `addHandler(handler: TryCatchHandler): Context` — Install a new error handler
- `setHandlers(handlers: LinkedList<TryCatchHandler>): Context` — Replace the error handlers

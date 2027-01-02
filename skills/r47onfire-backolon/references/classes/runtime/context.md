# Classes

## runtime

### `Context`
The Task being run, the Env it runs in, the traceback
accumulated so far, and the error handlers in force.

A context is immutable -- it is frozen on creation, and the operations that
conceptually extend it (Context.setScope,
Context.addTraceback, Context.addHandler) return a new context
and leave the original alone. A context is therefore only ever extended at
the points where its contents actually change -- a new environment, a new
stack entry, a new handler -- and a context captured at one point of the
evaluation describes that point forever.
```ts
constructor(task: Task, scope: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, callSite: Span | null, argForms: ArgForms | null, mode: GrammarMode | null): Context
```
**Properties:**
- `task: Task`
- `scope: Env` — The lexical Backolon environment forms evaluate in.
- `traceback: LinkedList<StackTreeNode>`
- `handlers: LinkedList<TryCatchHandler>`
- `callSite: Span | null` — Where the call currently being made was written, if known.
- `argForms: ArgForms | null` — The argument forms the current call's parameters were bound from (see
doargs). Null for a computed call.
- `mode: GrammarMode | null` — The grammar mode forms evaluate in; see GrammarMode.
- `eval: Builtin<any, any>`
- `tail_eval: Builtin<any, any>`
- `__repr__: Builtin<any, any>`
**Methods:**
- `setScope(scope: Env): Context` — Change the lexical environment
- `setMode(mode: GrammarMode | null): Context` — Change the grammar mode forms evaluate in
- `addTraceback(name: Identifier | undefined, location: Span, kind: StackEntryKind): Context` — Add a new traceback entry
- `withFunctionFrame(name: Identifier | undefined, location: Span, kind: StackEntryKind): Context` — Enter a function call: the `call` form's own control-flow frame, if it is
on top, is replaced by the function's frame at the call site, so a call
is one frame named for the callee rather than two.
- `setTraceback(tb: LinkedList<StackTreeNode>): Context`
- `withCallSite(callSite: Span): Context` — Record where the call being made was written
- `withArgForms(argForms: ArgForms | null): Context` — Record the argument forms the call being made was bound from
- `addHandler(handler: TryCatchHandler): Context` — Install a new error handler
- `setHandlers(handlers: LinkedList<TryCatchHandler>): Context` — Replace the error handlers

# runtime

| Class | Description |
|-------|-------------|
| [Block](block.md) | Wraps one or more unevaluated forms as a block: a callable that evaluates
them in order, in the environment they were written in, and returns the last
one's value. |
| [Context](context.md) | The Task being run, the Env it runs in, the traceback
accumulated so far, and the error handlers in force.

A context is immutable -- it is frozen on creation, and the operations that
conceptually extend it (Context.setScope,
Context.addTraceback, Context.addHandler) return a new context
and leave the original alone. A context is therefore only ever extended at
the points where its contents actually change -- a new environment, a new
stack entry, a new handler -- and a context captured at one point of the
evaluation describes that point forever. |
| [Env](env.md) | Key-value store for managing an environment, with inheritance from parent
environments. |
| [Yielded](yielded.md) | A value a script `yield` hands to its consumer, JS-yielded up the
TaskGen chain. |
| [YieldAllFrom](yield-all-from.md) | A value that should be an iterable and yield every value. |
| [BackolonGenerator](backolon-generator.md) | A running generator. Wraps a parked TaskGen and provides the yielded
values.

`__next__(send?)` steps the parked generator: a Yielded value is
returned to the caller and the generator stays parked; a promise is
re-yielded to the outer task driver to await, and its resolution is fed back
in -- so async inside the generator body (input(), host calls) is invisible
to both sides, as everywhere else. When the body finishes (or throws), the
generator is exhausted and every later `__next__` returns Ellipsis. The
body's return value is discarded: Ellipsis is the only exhaustion signal, so
a return value would have nowhere to go. |
| [GeneratorLambda](generator-lambda.md) | A generator function: a Lambda whose call does not run the body, but
captures the would-be invocation as a parked generator and returns it as a
BackolonGenerator. Made by the `gen` builtin from an ordinary fn,
keeping its body, closure, signature, and docstring.

`__iter__` calls it with no arguments, so `for x = genFn do ... end` works
when the generator takes no parameters. |
| [Return](return.md) | Thrown by a lambda invocation's `return` function. The token identifies the
invocation being returned from; whoever trampolines that invocation (the eval
loop that collected its token from a TailCall, or the TailCall's own unwrap)
catches it and yields the value. |
| [Lambda](lambda.md) | Base class for anything that can be called natively. It implements
SIGNATURE.

NOTE: This is a subclass of CallableClass so `typeof someCallable ===
"function"`. |
| [Handled](handled.md) | Thrown (as a plain Javascript error) when a `try` handler block finishes
normally: the error is handled, so the operation that raised it is abandoned
and the `try` it belongs to (identified by the tag) completes with the
block's value. |
| [BackolonVM](backolon-vm.md) | The Backolon VM, storing the module cache and handling task scheduling and
audit events. |
| [Task](task.md) |  |
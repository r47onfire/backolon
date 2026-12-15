# runtime

| Class | Description |
|-------|-------------|
| [Block](block.md) | Wraps one or more unevaluated forms as a block: a callable that evaluates
them in order, in the environment they were written in, and returns the last
one's value. |
| [Context](context.md) | The Task being run, the Env it runs in, the traceback
accumulated so far, and the error handlers in force.

A context is immutable -- it is frozen on creation, and the operations that
conceptually extend it (Context.setEnv, Context.addTraceback,
Context.addHandler) return a new context and leave the original alone.
A context is therefore only ever extended at the points where its contents
actually change -- a new environment, a new stack entry, a new handler -- and
a context captured at one point of the evaluation describes that point
forever. |
| [Env](env.md) | Key-value store for managing an environment, with inheritance from parent
environments. |
| [Yielded](yielded.md) | A value a script `yield` hands to its consumer, JS-yielded up the
TaskGen chain. |
| [YieldAllFrom](yield-all-from.md) | A value that should be an iterable and yield every value. |
| [BackolonGenerator](backolon-generator.md) |  |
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
| [BackolonVM](backolon-vm.md) | The Backolon VM, storing the module cache and handling task scheduling and
audit events. |
| [Task](task.md) |  |
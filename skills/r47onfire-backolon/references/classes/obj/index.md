# obj

| Class | Description |
|-------|-------------|
| [NativelyCallable](natively-callable.md) | Base class for anything that can be called natively. It implements
SIGNATURE.

NOTE: This is a subclass of CallableClass so `typeof someCallable ===
"function"`. |
| [Builtin](builtin.md) | A Javascript function wrapped up as a Callable, together with the signature
its calls are bound and evaluated against. |
| [CallableClass](callable-class.md) | Callable hack from https://stackoverflow.com/a/78553691. Subclasses of this
are actually functions, so `typeof instance === "function"`. |
| [NoTruthValue](no-truth-value.md) | A value with no truth value: testing it is an error. |
| [EllipsisType](ellipsis-type.md) | A value with no truth value: testing it is an error. |
| [None](none.md) | A dead reference used as an intermediary in a `?.` chain to denote once a
link's base was null or undefined. The chain is dead, and everything done
through it -- reads, writes, calls, deletions -- must quietly do nothing
instead of crashing.

A None is a Ref like any other, so it can be captured with `&`,
stored, and returned without evaporating. Reading it via `__get__` gives the
null or undefined it wraps. Writing it (via `__set__`, which is lazy)
discards the write and returns the None itself, so an assignment through the
chain never evaluates the right-hand side. Calling it is likewise lazy and
returns the None itself, so a call on the chain evaluates no arguments and
the chain stays dead for the next link. |
| [NoneWrapper](none-wrapper.md) | The wrapper a dot expression produces around a None, as it produces a
RefWrapper around any other reference: evaluation reads it (its
unwrap is the None's `__get__`, so a plain read of the chain yields the
wrapped null or undefined), while the assignment machinery resolves it back
to the None inside. |
| [Ref](ref.md) | A reference to an assignable slot, with a `__get__` and a `__set__` to read
and write it, and a `__del__` to delete it.

Per-location semantics live in subclasses. `__get__` and `__set__` are
Callables over get and assign; a subclass that only
stores values overrides get and set; a subclass that wants
control over the right-hand side's evaluation overrides assign
instead. |
| [NameRef](name-ref.md) | A reference to a variable: reads and writes go through the Env. |
| [MemberRef](member-ref.md) | A reference to a member of a container. Reads and writes dispatch through the
container's member-access dunders -- which ones depends on how the member was
addressed (see AttrRef and ItemRef). |
| [AttrRef](attr-ref.md) | A reference to `container.name`. Binds `this` as well. |
| [ItemRef](item-ref.md) | A reference to `container.(key)`. Does not bind `this`. |
| [BoundRef](bound-ref.md) | A Ref-valued attribute, bound to the receiver it was accessed through -- the
reference counterpart of a bound method.

When attribute lookup finds a duck-typed Ref as the attribute's value (a
`property` on a class, or any object with `__get__`/`__set__`), it instead
hands back a wrapped BoundRef, so a value position unwraps it by reading, an
assignment target position writes through it, and `del` deletes through it.
The duck Ref's `__get__`/`__set__`/ `__del__` run with `@` bound to the
receiver, exactly as a method found on the class would; any state of its own
lives in its closure (a property's fget/fset/fdel are captured that way).
Access through the class itself does not bind: `Foo.x` is the property
object, so it can be inspected, derived from (`Foo.x.getter(f)`), and patched
live (`Foo.x = ...`), and existing instances see the patch on their next
lookup.

A real Ref instance stored as an attribute already denotes a location, so it
is returned directly instead of being rebound. |
| [Wrapper](wrapper.md) | A value that wraps another value: produces the wrapped value from
__unwrap__. Task.eval unwraps every value it returns, unless
the wrapper is an instance of a wrapper class the caller is prepared to
receive. |
| [TailCall](tail-call.md) | A form's run handler returns this to say "my value is this other form's
value" -- a parenthesized form's inner form, a sequence block's last form, a
let's bindings. Task.eval handles it specially and evaluates the
wrapped form on the spot, with the whitelist the original caller passed, so a
wrapper the inner form produces reaches that caller instead of being
unexpectedly unwrapped on the way through.

TailCall.__unwrap__ is the same evaluation with no whitelist, for any
path that unwraps it outside of eval's inline handling. |
| [MacroWrapper](macro-wrapper.md) | A form produced as the result of a macro call. Evaluation unwraps it by
evaluating the form in the environment of the code that received it -- the
expansion happens where the result lands, not where it was made -- under a
MACRO_EXPANSION_RESULT traceback frame. A callable that wants its result
treated as code to expand (rather than as a value) returns one of these. |
| [RefWrapper](ref-wrapper.md) | The wrapper a location-producing form evaluates to: evaluation reads it (its
unwrap is the reference's `__get__`), while a caller that whitelists wrappers
-- the assignment machinery -- receives it whole and resolves it back to the
reference inside. |
| [LetWrapper](let-wrapper.md) | The wrapper a simple `let` evaluates to: the references it declared, plus the
let's value (the last binding's value). Evaluation unwraps it to that value,
so a `let` in a value position behaves exactly as before; a caller that
whitelists wrappers -- `export`, so `export let x = 1` exports x -- receives
the declared references whole. |
# Classes

## obj

### `MacroWrapper`
A form produced as the result of a macro call. Evaluation unwraps it by
evaluating the form in the environment of the code that received it -- the
expansion happens where the result lands, not where it was made -- under a
MACRO_EXPANSION_RESULT traceback frame. A callable that wants its result
treated as code to expand (rather than as a value) returns one of these.
*extends `Wrapper`*
```ts
constructor(form: CSTNode<any>, ctx?: Context): MacroWrapper
```
**Properties:**
- `name: Identifier` (optional)
- `form: CSTNode<any>` — The form to evaluate in the receiving code's place.
- `__unwrap__: Builtin<Signature<[], never, [], never>, any>` — Produce the wrapped value.

The default value is a Builtin that simply calls unwrap; a
subclass may replace it with another Callable after `super()`.

Unwrapping adopts the traceback of the context the wrapper was created
in, if it carries one: the wrapped value was produced there, so an error
reading it blames the producing form, not whatever later code happened to
unwrap it. The unwrap site's handlers and environment still apply -- only
the traceback is the creation point's.
- `ctx: Context` (optional) — The context the wrapper was created in, if any. A form's run handler
receives a context already carrying that form's traceback frame, so
passing it through is all a producing form has to do. Wrappers
created outside of a builtin (rare, but possible), with no producing
form, omit it and unwrap under the unwrap site's traceback.
**Methods:**
- `unwrap(ctx: Context): TaskGen<any>`
- `asReceived(): any` — What a caller that whitelisted this wrapper class receives.

In general, wrappers that carry other metadata beyond the wrapped object
should return themselves from here (which is the default); if there is no
extra metadata (such as with RefWrapper) then it should return the
wrapped object from here.

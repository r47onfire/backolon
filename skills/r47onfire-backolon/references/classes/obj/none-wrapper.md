# Classes

## obj

### `NoneWrapper`
The wrapper a dot expression produces around a None, as it produces a
RefWrapper around any other reference: evaluation reads it (its
unwrap is the None's `__get__`, so a plain read of the chain yields the
wrapped null or undefined), while the assignment machinery resolves it back
to the None inside.
*extends `RefWrapper`*
```ts
constructor(none: None, ctx?: Context): NoneWrapper
```
**Properties:**
- `ref: Ref`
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
- `asReceived(): Ref` — What a caller that whitelisted this wrapper class receives.

In general, wrappers that carry other metadata beyond the wrapped object
should return themselves from here (which is the default); if there is no
extra metadata (such as with RefWrapper) then it should return the
wrapped object from here.

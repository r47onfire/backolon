# Classes

## obj

### `RefWrapper`
The wrapper a location-producing form evaluates to: evaluation reads it (its
unwrap is the reference's `__get__`), while a caller that whitelists wrappers
-- the assignment machinery -- receives it whole and resolves it back to the
reference inside.
*extends `Wrapper`*
```ts
constructor(ref: Ref, ctx?: Context): RefWrapper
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

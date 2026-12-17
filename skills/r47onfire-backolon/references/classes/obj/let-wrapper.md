# Classes

## obj

### `LetWrapper`
The wrapper a simple `let` evaluates to: the references it declared, plus the
let's value (the last binding's value). Evaluation unwraps it to that value,
so a `let` in a value position behaves exactly as before; a caller that
whitelists wrappers -- `export`, so `export let x = 1` exports x -- receives
the declared references whole.
*extends `Wrapper`*
```ts
constructor(refs: readonly Ref[], value: any, ctx?: Context): LetWrapper
```
**Properties:**
- `refs: readonly Ref[]` — The locations the let declared, in declaration order.
- `value: any` — The let's value: the last binding's value.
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
- `unwrap(_ctx: Context): TaskGen<any>`
- `asReceived(): any` — What a caller that whitelisted this wrapper class receives.

In general, wrappers that carry other metadata beyond the wrapped object
should return themselves from here (which is the default); if there is no
extra metadata (such as with RefWrapper) then it should return the
wrapped object from here.

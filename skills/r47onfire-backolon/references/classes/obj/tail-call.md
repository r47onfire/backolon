# Classes

## obj

### `TailCall`
A form's run handler returns this to say "my value is this other form's
value" -- a parenthesized form's inner form, a sequence block's last form, a
let's bindings. Task.eval handles it specially and evaluates the
wrapped form on the spot, with the whitelist the original caller passed, so a
wrapper the inner form produces reaches that caller instead of being
unexpectedly unwrapped on the way through.

TailCall.__unwrap__ is the same evaluation with no whitelist, for any
path that unwraps it outside of eval's inline handling.
*extends `Wrapper`*
```ts
constructor(form: CSTNode<any>, env: Env, ctx?: Context, returnToken?: ControlToken): TailCall
```
**Properties:**
- `form: CSTNode<any>` — The form to evaluate in the returning form's place.
- `env: Env` — The environment to evaluate it in (a forwarder may cross scopes).
- `returnToken: ControlToken` (optional) — The return token of the lambda invocation whose body this is, when
this tail call is a lambda invocation rather than a form merely
forwarding another form. The eval loop that trampolines it collects
the token, so a `return` for that invocation -- or for any earlier
invocation tail-called into it, whose token the same loop also
collected -- ends the whole trampoline with the returned value. A
forwarding form's TailCall has no token.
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

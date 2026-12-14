# Classes

## runtime

### `BackolonGenerator`
A running generator. Wraps a parked TaskGen and provides the

`__next__(send?)` steps the parked generator: a Yielded value is
returned to the caller and the generator stays parked; a promise is
re-yielded to the outer task driver to await, and its resolution is fed back
in -- so async inside the generator body (input(), host calls) is invisible
to both sides, as everywhere else. When the body finishes (or throws), the
generator is exhausted and every later `__next__` returns Ellipsis. The
body's return value is discarded: Ellipsis is the only exhaustion signal, so
a return value would have nowhere to go.
*implements `Iterable`, `Iterator`*
```ts
constructor(gen: TaskGen<any>): BackolonGenerator
```
**Properties:**
- `__iter__: Builtin<Signature<[], never, [], never>, BackolonGenerator>`
- `__next__: Builtin<{ head: ["send"]; tail: []; byName: { send: { kind: "normal"; opt: true } } }, any>`

# Types & Enums

## doc

### `DocNode`
Documentation tree markup node

- `i` = italics
- `b` = bold
- `p` = paragraph
- `c` = inline code
- `u` = unordered list (bullets)
- `o` = ordered list (numbers)
- `l` = list item
- `r` = reference to another function/macro
- `a` = external link: href, then display nodes (normal text markup, not
  code-styled like a reference)
```ts
string | ["i", ...DocNode[]] | ["b", ...DocNode[]] | ["p", ...DocNode[]] | ["c", ...DocNode[]] | ["u", ...DocNode[]] | ["o", ...DocNode[]] | ["l", index: number | null, ...DocNode[]] | ["r", code: string] | ["r", display: string, path: string] | ["a", href: string, ...DocNode[]]
```

### `DocMetadata`
Documentation metadata tags, from header
**Properties:**
- `tag: string`
- `type: DocNode` (optional)
- `name: DocNode` (optional)
- `default: DocNode` (optional)
- `flags: string[]` (optional)
- `groups: DocMetadata[]` (optional)
- `description: DocNode[]` (optional)

### `DocMetadataParser`
Metadata parser that takes the lines on and after the tag and parses it into
a DocMetadata
```ts
(lines: string[], tag: string) => Omit<DocMetadata, "groups">
```

### `Doc`
Parsed documentation data for something (e.g. builtin function, lambda)
**Properties:**
- `meta: DocMetadata[]` — Rendered header data
- `body: DocNode[]` — Rendered body documentation data. each outer list is a single paragraph

### `HasDocstring`
Interface for a thing that has a docstring.
**Properties:**
- `doc: string`

### `Documented`
Interface for a thing that carries its own docstring. The docstring is raw
text in the format parseDoc parses (with whichever tag parsers apply
to the thing), and is `undefined` when the thing is undocumented.
**Properties:**
- `__doc__: string | undefined`

## errors

### `StackTreeNode`
Tree node representing a compressed stack trace
```ts
Readonly<{ leaf: false; count: number; children: StackTreeNode[]; hash: number } | { leaf: true; name: Identifier | undefined; location: Span; kind: StackEntryKind; hash: number }>
```

### `BackolonErrorArgs`

### `BackolonErrorMessageKey`
```ts
keyof BackolonErrorArgs
```

### `StackEntryKind`
- `SYNTAX` = `0`
- `FUNCTION` = `1`
- `MACRO_EXPANSION_RESULT` = `2`
- `PARAMETER` = `3`
- `CONTROL_FLOW` = `4`

## highlight

### `HighlightSpan`
A span of source with a highlight tag from the grammar's tag combinators.
**Properties:**
- `begin: number`
- `end: number`
- `tag: string`

## obj

### `Signature`
How a callable takes its arguments: although it isn't actually implemented
that way for performance reasons, for all intents and purposes a call is
always passed a single mixed-positional-and-keyword collection/record, and
the signature destructures its values into into the named parameters.

Positional arguments fill the head parameters from the front of the
argument list and the tail parameters from the back; whatever is left
between them goes to the posRest parameter, and keyword arguments fill
(non-rest) parameters by name, with whatever is left over going to the
kwRest parameter. If it's not possible to put an argument somewhere
(e.g. too many arguments when there isn't a positional rest parameter), an
error is thrown.

The signature also drives evaluation: when a call's arguments are still raw
forms, callValue processes each one according to its parameter's
ParamKind.

callValue passes the callee the bound values in the order: head
values, the positional rest collection, tail values, and the keyword rest
record.
**Properties:**
- `byName: Record<H[number] | P | T[number] | K, SignatureParam>` — Lookup table mapping name to actual parameter metadata.
- `head: H` — The parameters anchored to the start of the call site.
- `posRest: P` (optional) — Binds the positional arguments left between head and tail.
- `tail: T` — The parameters anchored to the start of the call site.
- `kwRest: K` (optional) — Binds the keyword arguments no named parameter claimed.
- `closureEnv: Env` (optional) — Closure env for creating the dynamic scope for evaluating defaults in.

### `ParamKind`
How a parameter's argument is supplied to it: a "normal" parameter binds the
argument's value; a "macro" parameter (a macro parameter) binds the
argument's raw form, unevaluated; a "block" parameter binds the argument's
form wrapped as a block -- a callable that evaluates the form in the caller's
scope when invoked. A lazy or block parameter cannot be given an
already-computed value.
```ts
"normal" | "macro" | "block"
```

### `SignatureParam`
One parameter of a Signature: one field of the call's argument record,
destructured into the callee's scope when the call is bound.
**Properties:**
- `kind: ParamKind`
- `opt: boolean` (optional) — True if the parameter is optional
- `defaultForm: CSTNode<any>` (optional) — The form that fills the parameter when no argument is given, processed
the same way an argument would be: evaluated for a normal parameter,
bound as-is for a lazy one, wrapped as a block for a block one. Only
meaningful when SignatureParam.opt is true.
- `options: Record<Identifier, CSTNode<any>>` (optional) — Named enum options: a mapping from an option's name to the expression for
it. An argument written as an option (`.name`) for this parameter is
filled by evaluating the mapped expression instead.
- `wrappers: readonly WrapperClass[]` (optional) — The wrapper classes a normal parameter's argument is evaluated
whitelisting: a wrapper of one of these classes reaches the callee
instead of being unwrapped on the way in. Only meaningful for a normal
parameter -- a macro or block parameter never evaluates its argument at
all.
- `pattern: CSTNode<any>` (optional) — A destructuring pattern the argument is distributed into in the callee's
scope instead of binding the parameter's name: a collection pattern
(`fn([a, b])`, `` fn([`x:]) ``) or a this form (`fn(@x)`, which assigns
the argument to `@x`). Only meaningful for a normal parameter of a
Backolon lambda, which performs the destructuring on entry; the
parameter's name is then only its keyword name (for `@x`) or an internal
placeholder (for a collection pattern).

### `SignatureToParameters`
```ts
T extends Signature<infer H, infer P, infer T, infer K> ? [...AnyTuple<H, unknown>, ...([P] extends [never] ? [] : [unknown[]]), ...AnyTuple<T, unknown>, ...([K] extends [never] ? [] : [Record<K, unknown>])] : never
```

### `BuiltinFunc`
A real function, ready to be wrapped in a Builtin: it is called with
the Context the call runs in, and then the call's own arguments. See
Signature for the order the arguments are passed.

Note that a builtin function that is meant to _return_ a Javascript generator
to be usable by Backolon code, must instead return the generator _from_
another Javascript generator or promise. This is because any generator-like
return value will be interpreted as a TaskGen, and if it is directly
returned, the values it yields will be exhausted and fed back into it
immediately by the TaskGen driver loop, instead of letting the Backolon code
use it.
```ts
(ctx: Context, args: SignatureToParameters<P>) => TaskGen<R> | PromiseLike<R> | R
```

### `WrapperClass`
A class of wrappers, as threaded through the evaluation context.
```ts
(args: any[]) => Wrapper
```

### `CallableObject`
A duck-typed callable: its `__call__` is another Callable. Layers wrap layers
until a native implementation (a NativelyCallable) bottoms the chain
out; the signature a call is bound against is that bottom implementation's
own, read under SIGNATURE.
**Properties:**
- `__call__: Callable<P, R>`

### `ConstructibleObject`
A duck-typed constructible: its `__new__` is another Callable, which makes
and returns an instance of it, Python-style. Construction is a call to
`__new__` with the constructible itself as `this` (see constructValue).
Importing Backolon monkey-patches a default `__new__` into
`Function.prototype`, so every function is constructible; a class-like
callable shadows it with its own `__new__` and need not be callable at all.
**Properties:**
- `__new__: Callable<P, R>`

### `Callable`
Anything that can be called through callValue: either a duck-typed object
whose `__call__` is another Callable, or a NativelyCallable wrapping
a real function. A raw Javascript function is not Callable by itself, but
importing Backolon monkey-patches a `__call__` implementation into
`Function.prototype`.
```ts
CallableObject<P, R> | NativelyCallable<P, R>
```

### `NoncommutativeMathable`
**Properties:**
- `__add__: Callable<Signature<["arg"], never, [], never>, any>`
- `__sub__: Callable<Signature<["arg"], never, [], never>, any>`
- `__mul__: Callable<Signature<["arg"], never, [], never>, any>`
- `__div__: Callable<Signature<["arg"], never, [], never>, any>`
- `__matmul__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__pow__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__mod__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__and__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__or__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__xor__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__shl__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__shr__: Callable<Signature<["arg"], never, [], never>, any>` (optional)

### `Negateable`
**Properties:**
- `__neg__: Callable<Signature<[], never, [], never>, any>`

### `Absable`
**Properties:**
- `__abs__: Callable<Signature<[], never, [], never>, any>`

### `Sized`
**Properties:**
- `__len__: Callable<Signature<[], never, [], never>, number | NotImplementedType>`

### `Container`
**Properties:**
- `__contains__: Callable<Signature<["arg"], never, [], never>, boolean | NotImplementedType>`

### `Iterable`
**Properties:**
- `__iter__: Callable<Signature<[], never, [], never>, Iterator>`

### `Iterator`
**Properties:**
- `__next__: Callable<Signature<["send"], never, [], never>, any>`

### `Subscriptable`
A value whose items can be read and written with `x.(key)` access.
**Properties:**
- `__getitem__: Callable<Signature<["arg"], never, [], never>, any>`
- `__setitem__: Callable<Signature<["a", "b"], never, [], never>, void>`

### `Nameable`
**Properties:**
- `__set_name__: Callable<Signature<["arg"], never, [], never>, void>`

### `Boring`
**Properties:**
- `__boring__: boolean | Callable<Signature<[], never, [], never>, boolean>` — True if the object is "boring" and should not be tracked for datum labels
by `repr()`. Either a plain boolean, or a zero-argument method returning
one, for types where boringness depends on the instance (interned symbols
are boring, uninterned ones are not). The default on Object.prototype is
false, so values are not considered boring until they explicitly opt in.

### `Stringable`
A value that can turn itself into a string, e.g. for interpolation.
**Properties:**
- `__str__: Callable<Signature<[], never, [], never>, string>`

### `HasRepr`
**Properties:**
- `__repr__: Callable<Signature<[], never, [], never>, string>` — The unambiguous form of the value, as `repr()` returns it. Container
implementations format their elements by calling `repr()` back, so shared
and cyclic structure gets datum labels.

### `Mathable`
**Properties:**
- `__radd__: Callable<Signature<["arg"], never, [], never>, any>`
- `__rsub__: Callable<Signature<["arg"], never, [], never>, any>`
- `__rmul__: Callable<Signature<["arg"], never, [], never>, any>`
- `__rdiv__: Callable<Signature<["arg"], never, [], never>, any>`
- `__rmatmul__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__rpow__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__rmod__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__rand__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__ror__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__rxor__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__rshl__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__rshr__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__add__: Callable<Signature<["arg"], never, [], never>, any>`
- `__sub__: Callable<Signature<["arg"], never, [], never>, any>`
- `__mul__: Callable<Signature<["arg"], never, [], never>, any>`
- `__div__: Callable<Signature<["arg"], never, [], never>, any>`
- `__matmul__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__pow__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__mod__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__and__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__or__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__xor__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__shl__: Callable<Signature<["arg"], never, [], never>, any>` (optional)
- `__shr__: Callable<Signature<["arg"], never, [], never>, any>` (optional)

### `Invertable`
**Properties:**
- `__invert__: Callable<Signature<[], never, [], never>, any>`

### `Comparable`
**Properties:**
- `__lt__: Callable<Signature<["arg"], never, [], never>, boolean | NotImplementedType>` (optional)
- `__gt__: Callable<Signature<["arg"], never, [], never>, boolean | NotImplementedType>` (optional)
- `__le__: Callable<Signature<["arg"], never, [], never>, boolean | NotImplementedType>` (optional)
- `__ge__: Callable<Signature<["arg"], never, [], never>, boolean | NotImplementedType>` (optional)
- `__eq__: Callable<Signature<["arg"], never, [], never>, boolean | NotImplementedType>` (optional)
- `__ne__: Callable<Signature<["arg"], never, [], never>, boolean | NotImplementedType>` (optional)

### `ComparisonOp`
```ts
"lt" | "gt" | "le" | "ge" | "eq" | "ne"
```

## runtime

### `BackolonAuditEvents`
Map of the audit events a BackolonVM can emit through its event
dispatcher, from event name to payload type. These events mark operations
that are potentially unsafe or reach outside the sandbox (host-language
interop), so an embedding application can hook, log, or veto them. Additional
events may be registered by index signature.
**Properties:**
- `add_audit_hook: void`
- `construct_js_function: [f: NewableFunction, args: any[]]`
- `call_js_function: [f: Function, args: any[]]`
- `object_get_prop: [key: PropertyKey, o: any]`
- `object_set_prop: [key: PropertyKey, o: any, value: any]`
- `object_del_prop: [key: PropertyKey, o: any]`
- `loop_check: number`
- `tail_call_check: number`
- `allocation_check: number`
- `eval: [source: any]`

### `ArgForms`
The argument forms a call's parameters were bound from, by parameter name. A
rest parameter's entry is the forms its items came from, in order, with
undefined for items that arrived as computed values (a splat's items); a
parameter filled entirely from computed values has no entry.
```ts
ReadonlyMap<Identifier, CSTNode<any> | readonly (CSTNode<any> | undefined)[] | undefined>
```

### `TaskEvents`
Map of the lifecycle events that a Task can emit.
**Properties:**
- `finish: any`
- `error: BaseBackolonError`

### `TaskGen`
A unit of Backolon evaluation: JS-yields promise parks for the task driver to
await, and Yielded wrappers for a generator consumer.
```ts
Generator<PromiseLike<any> | Yielded, T, any>
```

## runtime/builtins

### `CapturedTarget`
A resolved assignment target: a single reference, or a tree of them shaped
like a destructuring pattern (a list for a list pattern, an object by key for
a map pattern).
```ts
Ref | CapturedTarget[] | { [key: string]: CapturedTarget }
```

### `BackolonGrammarHooks`
**Properties:**
- `doc: string` (optional) — Documentation for this grammar rule, in the docstring format
parseDoc parses: summary paragraphs, then `.parent` / `.operator`
tags organizing the rule for the docs. Surface forms are derived from the
definition itself, not restated here. This is what `help`, completion
popups, and the website's syntax reference read.

<!-- truncated -->

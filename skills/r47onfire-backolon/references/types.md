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
Message key -&gt; offense tuple. An interface (not a type alias) so host
programs can add their own keys by declaration merging.
**Properties:**
- `backolon.variable.nonexistent: [name: string]`
- `backolon.variable.readonly: [name: string]`
- `backolon.variable.unshadowable: [name: string]`
- `backolon.variable.invalid_assignment: [target: any]`
- `backolon.variable.invalid_declaration: [target: any]`
- `backolon.variable.destructure_mismatch: [value: any]`
- `backolon.operator.binary.incompatible_types: [op: string, left: any, right: any]`
- `backolon.operator.divide_by_zero: [left: any, right: any]`
- `backolon.operator.result_too_big: []`
- `backolon.operator.unary.wrong_type: [op: string, obj: any]`
- `backolon.operator.compare.wrong_type: [op: string, left: any, right: any]`
- `backolon.operator.compare.unorderable: [left: any, right: any]`
- `backolon.call.not_callable: [obj: any]`
- `backolon.call.not_constructible: [obj: any]`
- `backolon.call.implemented_by_self: [obj: any, parents: any[]]`
- `backolon.call.duplicate_argument: [name: Identifier]`
- `backolon.call.lazy_computed: [name: Identifier]`
- `backolon.call.missing_argument: [name: Identifier]`
- `backolon.call.too_many_arguments: []`
- `backolon.call.unknown_keyword: [name: Identifier]`
- `backolon.call.no_such_option: [name: Identifier, options: Identifier[]]`
- `backolon.call.kw_splat.not_a_mapping: [obj: any]`
- `backolon.call.kw_splat.lazy_computed: [obj: any]`
- `backolon.call.bad_parameter: [node: CSTNode<any>]`
- `backolon.block.not_a_mapping: [obj: any]`
- `backolon.trycatch.invalid_guard: [guard: any]`
- `backolon.trycatch.resume_without_site: [error: any]`
- `backolon.always.not_a_name: [form: CSTNode<any>]`
- `backolon.eval.unknown_cst_type: [node: CSTNode<any>]`
- `backolon.eval.cst_type_not_runnable: [node: CSTNode<any>]`
- `backolon.eval.not_a_cst_node: [obj: any]`
- `backolon.eval.async: []`
- `backolon.eval.yield_outside_generator: []`
- `backolon.generator.not_a_function: [obj: any]`
- `backolon.eval.not_iterable: [obj: any]`
- `backolon.eval.no_this: []`
- `backolon.eval.no_super: []`
- `backolon.eval.stale_control: [name: string, ownerKind: string]`
- `backolon.eval.no_attribute: [obj: any, name: string]`
- `backolon.eval.no_key: [obj: any, key: any]`
- `backolon.eval.index_out_of_range: [obj: any, index: any]`
- `backolon.throw.not_an_error: [obj: any]`
- `backolon.macro.not_a_form: [obj: any]`
- `backolon.del.not_a_reference: [obj: any]`
- `backolon.eval.not_exported: [module: string, name: string]`
- `backolon.export.invalid: [obj: any]`
- `backolon.export.not_module_level: [name: string]`
- `backolon.eval.no_length: [obj: any]`
- `backolon.eval.bad_length: [obj: any, bad: any]`
- `backolon.eval.not_a_boolean: [obj: any, bad: any]`
- `backolon.eval.mixed_list_and_map: []`
- `backolon.eval.quasiquote.too_many_unquotes: [node: CSTNode<any>]`
- `backolon.eval.quasiquote.bad_splice: [obj: any]`
- `backolon.eval.panic: [e: any]`
- `backolon.eval.recursion_limit: []`
- `backolon.eval.step_limit: [limit: number]`
- `backolon.syntax.unparsed: [node: CSTNode<any>]`
- `backolon.syntax.fatal: [message: string, node: CSTNode<any>]`
- `backolon.eval.ellipsis_truthiness: []`
- `backolon.eval.not_implemented_truthiness: []`
- `backolon.eval.not_deletable: [obj: any]`
- `backolon.string.unknown_escape: [esc: any]`
- `backolon.regex.invalid: [pattern: string, flags: string, reason: string]`
- `backolon.import.main_cycle: []`
- `backolon.import.circular: [culprits: string[]]`
- `backolon.import.unresolvable: [href: string]`
- `backolon.import.not_found: [href: string]`
- `backolon.import.specifier_type: [spec: any]`
- `backolon.import.use_type: [obj: any]`
- `backolon.import.frozen: []`
- `backolon.grammar.rule_exists: [name: string]`
- `backolon.grammar.not_an_entry: [value: any]`
- `backolon.grammar.no_such_rule: [name: string]`
- `backolon.grammar.no_alternative: [rule: string, selector: string]`
- `backolon.grammar.ambiguous_alternative: [rule: string, selector: string]`
- `backolon.grammar.last_alternative: [rule: string]`
- `backolon.grammar.bad_reader_macro_name: [name: string]`
- `backolon.grammar.bad_regex: [pattern: any]`
- `backolon.grammar.bad_rule: [obj: any]`
- `backolon.repr.not_a_string: [obj: any]`
- `backolon.class.not_callable: [name: string]`
- `backolon.class.bad_new: [name: string]`
- `backolon.class.no_init: [name: string]`
- `backolon.class.bad_base: [base: any]`
- `backolon.class.bad_super: [args: any]`
- `backolon.class.super_no_class: [obj: any]`
- `backolon.class.not_a_class: [a: any, b: any]`
- `backolon.class.no_getter: []`
- `backolon.class.no_setter: []`
- `backolon.class.no_deleter: []`
- `backolon.vars.no_vars: [obj: any]`
- `backolon.eval.bad_source: [source: any]`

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

<!-- truncated -->

# Variables & Constants

## doc

### `EmptyTag`
Parser for a blank tag that only serves as a flag and carries no content.
```ts
const EmptyTag: DocMetadataParser
```

### `ParamTag`
Parser for a param tag (pretty common) with the form `{type} name -
description` or `{type} [name=default] - description`
```ts
const ParamTag: DocMetadataParser
```

### `ReturnsTag`
Parser for a returns tag (pretty common) with the form `{type} - description`
```ts
const ReturnsTag: DocMetadataParser
```

### `ThrowsTag`
Parser for a throws tag for throwing errors
```ts
const ThrowsTag: DocMetadataParser
```

### `OpcodeParsers`
Metadata parsers used for the JEB stack machine opcode docstrings
```ts
const OpcodeParsers: Record<string, DocMetadataParser>
```

### `FuncOrMacroTag`
Metadata parser for the func or macro tags
```ts
const FuncOrMacroTag: DocMetadataParser
```

### `FunctionOrMacroParsers`
Metadata parsers used for the high(er)-level JEB function or macro docstrings
```ts
const FunctionOrMacroParsers: Record<string, DocMetadataParser>
```

## errors

### `english`
```ts
const english: Record<string, any>
```

## obj

### `SIGNATURE`
The key a native callable's signature is read by. Signature resolution
reduces a callable down its `__call__` chain to the native implementation at
the bottom and reads the signature from there under this symbol. From a
Backolon script's perspective, the signature can only be implicitly defined
by assigning something that implements this symbol.
```ts
const SIGNATURE: typeof SIGNATURE
```

### `NO_ARGS_SIG`
The signature of a callable that takes no arguments at all.
```ts
const NO_ARGS_SIG: Signature<[], never, [], never>
```

### `ONE_ARG_SIG`
The signature of a binary operator: one positional parameter, `arg` (the
other side is passed as the `this` value).
```ts
const ONE_ARG_SIG: Signature<["arg"], never, [], never>
```

### `ARGUMENTS_SIG`
The signature of a raw function, called through its `__call__`: every
argument is collected into the `arguments` positional rest parameter.
```ts
const ARGUMENTS_SIG: Signature<[], "arguments", [], never>
```

### `NotImplemented`
```ts
const NotImplemented: typeof NotImplemented
```

### `SET_SIG`
The signature of a reference's `__set__` (one lazy parameter which gets the
right-hand side CSTNode)
```ts
const SET_SIG: Signature<["value"], never, [], never>
```

## runtime

### `BLOCK_SIG`
```ts
const BLOCK_SIG: Signature<[], "injected", [], never>
```

## runtime/builtins

### `backolonGrammar`
The Backolon grammar.

The expression rules form a precedence chain from loosest to tightest:

- `expr`
- `cascade`
- `pipe`
- `implicit_call`
- `assign_rev`
- `assignment`
- `ternary`
- `logical`
- `comparison`
- `predicate`
- `containment`
- `bitwise`
- `bitshift`
- `sum`
- `term`
- `factor`
- `indexing`
- `primary`

Binary levels are written left-recursively (the parser grows the recursion),
and after matching an operator each level first checks a negative lookahead
on `assign_op` -- so `a += b` is not misread as a binary `+` followed by a
prefix `=` assignment -- and then cuts to commit the level.
```ts
const backolonGrammar: Readonly<Record<string, GrammarEntry<string, BackolonGrammarHooks>>>
```

### `all_tags`
Every highlight tag name used anywhere in backolonGrammar, collected
by walking all of its combinator trees (e.g. for building a syntax-highlight
theme).
```ts
const all_tags: Set<string>
```

### `hexEscape`
```ts
const hexEscape: Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined
```

### `knownEscape`
```ts
const knownEscape: Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined
```

### `nameValue`
A name evaluates to a wrapper around a reference to the variable. Evaluation
reads the wrapper for any caller that did not whitelist wrappers, so the read
-- including the error for a name that does not exist -- happens in the
reference's `__get__`, not here.
```ts
const nameValue: FormImpl
```

### `nameDestructure`
Destructuring into a name: declare it, or write through its reference.
```ts
const nameDestructure: DestructureImpl
```

### `indexingValue`
An indexing evaluates to a reference to the member: the base is evaluated,
then each (operator, member) link builds an IndexRef over the previous link's
value. Only the last link stays a reference; the evaluation of the whole form
reads it, as with a name.
```ts
const indexingValue: FormImpl
```

### `callImpl`
A call: evaluate the callee, then call it with the argument forms, which the
call machinery binds against its signature. If the callee returns a reference
it is returned as-is; the caller of the whole form decides whether it is read
(the usual case) or assigned through.
```ts
const callImpl: FormImpl
```

### `collectionValue`
A collection literal: an object if it has keyword items, an array otherwise.
The keyword items are `kw` pairs, `` `name: `` shorthands (the key is the
name as written, the value is what it evaluates to) and `...:` splats (the
value must be a mapping, whose entries are merged in). The positional items
are plain expressions and `...` splats (the value must be iterable -- the
same rule as a call's splat -- and its items are spread in place). Mixing the
two kinds is an error.
```ts
const collectionValue: FormImpl
```

### `collectionDestructure`
Destructuring into a collection pattern: the value's parts go to the
corresponding subpatterns -- by position for a list pattern, by key for a map
pattern.
```ts
const collectionDestructure: DestructureImpl
```

### `comparisonImpl`
A comparison chain: each adjacent pair is compared in turn, with each operand
evaluated exactly once; the chain is the Boolean conjunction of its links.
```ts
const comparisonImpl: FormImpl
```

### `ternaryImpl`
`cond ? then : else`: only the taken branch is evaluated.
```ts
const ternaryImpl: FormImpl
```

### `negateImpl`
`-x`: the operand's `__neg__`.
```ts
const negateImpl: (ctx: Context, node: CSTNode<any>) => TaskGen<any>
```

### `bitNotImpl`
`~x`: the operand's `__invert__`.
```ts
const bitNotImpl: (ctx: Context, node: CSTNode<any>) => TaskGen<any>
```

### `posImpl`
`+x`: the operand's `__abs__`.
```ts
const posImpl: (ctx: Context, node: CSTNode<any>) => TaskGen<any>
```

### `quoteImpl`
`` `form ``: quote. A name quotes to its own text; anything else quotes to a
block holding the form, which evaluates it in the environment the quote was
written in when called.
```ts
const quoteImpl: FormImpl
```

### `valueImpl`
A synthetic `value` form: evaluates to the value an unquote embedded.
```ts
const valueImpl: FormImpl
```

### `unquoteImpl`
An unquote that reaches evaluation was never inside a template.
```ts
const unquoteImpl: FormImpl
```

### `unquoteSplicingImpl`
An unquote-splicing that reaches evaluation has nothing to splice into.
```ts
const unquoteSplicingImpl: FormImpl
```

### `quasiquoteImpl`
`{...}`: a template. The unquotes that belong to this template (depth 1) are
evaluated and embedded in the form; the result is a block holding the
rewritten forms, in the environment the template was written in. Deeper
unquotes belong to nested templates and are left for them.

The rewrite goes through the CST rewriter in three passes: gather the depth-1
unquotes and unquote-splicing, compute what each one is replaced with
(evaluating it -- the rewriter itself is synchronous, so this cannot happen
inside a visitor), then walk again to apply the replacements.
```ts
const quasiquoteImpl: FormImpl
```

### `notImpl`
`!x`: the boolean negation of the operand's truthiness.
```ts
const notImpl: FormImpl
```

### `lengthImpl`
`#x`: the operand's `__len__`.
```ts
const lengthImpl: FormImpl
```

### `richCollectionImpl`
`%x`: the rich-collection prefix -- a list becomes a Set of its items, a map
literal becomes a real Map; Sets and Maps are already rich. Any other value
is identity.
```ts
const richCollectionImpl: FormImpl
```

### `needleInHaystackImpl`
`needle in haystack`, or `needle &lt;: haystack`.
```ts
const needleInHaystackImpl: FormImpl
```

### `haystackHasNeedleImpl`
`haystack has needle`, or `haystack :&gt; needle`.
```ts
const haystackHasNeedleImpl: FormImpl
```

### `normalPredicateImpl`
`a is b`: `b(a)`
```ts
const normalPredicateImpl: FormImpl
```

### `invertedPredicateImpl`
`a is not b`: `!b(a)`
```ts
const invertedPredicateImpl: FormImpl
```

### `bodyExprsImpl`
A block body: a single same-line form, or an `exprs` sequence. Either way it
is one child, forwarded as-is.
```ts
const bodyExprsImpl: FormImpl
```

### `doImpl`
`do ... end` / `begin ... end`: a block; its body's value is its own.
```ts
const doImpl: FormImpl
```

### `ifImpl`
`if cond then ... else ... end`: the taken branch is the value; an untaken
branch without an `else` is `null`.
```ts
const ifImpl: FormImpl
```

### `whileImpl`
`while cond ... end`: re-evaluates the condition before each iteration; the
value is the last body value, or `null` if the body never ran. `break(value)`
ends the loop early and supplies its value instead.
```ts
const whileImpl: FormImpl
```

### `forImpl`
```ts
const forImpl: FormImpl
```

### `normalPipeImpl`
`value |&gt; form`: evaluate the form with `it` bound to the value. The form is
usually an expression that mentions `it`, which is how the value flows into
it.
```ts
const normalPipeImpl: FormImpl
```

### `filterPipeImpl`
`values |?&gt; form`: keep the items the form, evaluated with `it` bound to each
item in turn, is truthy for. The result is the same kind of collection as the
input.
```ts
const filterPipeImpl: FormImpl
```

### `reducePipeImpl`
`values |+&gt;[seed] form`: fold the items into one value. The seed form (an
exprs, so an empty bracket starts from null) is the initial accumulator; the
step form runs per item with `_` bound to the accumulator so far and `it` to
the item, and its value is the next accumulator.
```ts
const reducePipeImpl: FormImpl
```

### `mapPipeImpl`
`values |*&gt; form`: replace each item with the form's value, evaluated with
`it` bound to the item. A Map keeps its keys and maps its entries' values; a
string maps to a list of the results, since they need not be characters.
```ts
const mapPipeImpl: FormImpl
```

### `withImpl`
`with manager ... end`, after Python's `with` -- and, because Backolon errors
are resumable, Scheme's dynamic-wind.

The header is a manager expression; if it is an assignment or a bare name,
`__enter__`'s result is bound to that variable for the body's duration. For
the body's duration a catch-all handler is registered: when an error is
routed to it, `__exit__` is called with the error. A truthy verdict
suppresses the error and ends the `with` early with the verdict as its value;
a falsy one declines, leaving the error to propagate -- possibly to be
resumed by an outer handler, which lands execution back inside the body with
the `with` still in effect. An error that unwinds as a throw is offered to
`__exit__` the same way, unless the handler already presented it. On every
other exit -- normal completion, `break`/`continue`, an unsuppressed throw --
`__exit__` runs with `null`; non-error exits cannot be suppressed.
```ts
const withImpl: FormImpl
```

### `alwaysImpl`
`always @(names...) ... end`: reactive watchers. Only variable names can be
watched -- only `Env` can store watchers, and it stores them per name. The
body runs once at registration, then again whenever any watched name is
assigned (watchers fire on assignment, not on `let`). The watchers are
registered after the first run, so the body's own assignments during it don't
retrigger it. The value is the first run's value.
```ts
const alwaysImpl: FormImpl
```

### `fnImpl`
`fn(params) ... end`: a Lambda over the body, closing over the current
environment, with the declared signature (whose defaults evaluate in a scope
over this environment, per the signature's closure env).
```ts
const fnImpl: FormImpl
```

### `trycatchImpl`
`try ... catch ... else ... finally ... end`.

Each `catch` becomes a handler on the context the body is evaluated with: its
guard form evaluates (now, in the current environment) to the error class it
catches -- no guard catches every Backolon error -- and its body becomes a
block, which is how the error machinery calls handlers. Errors routed through
`handleError` inside the body resume at their site with the handler's value;
an error that unwinds to here as a throw is matched against the same
handlers, and the handler's value becomes the try's. The `else` body runs,
and supplies the value, only when the body completes without an error
escaping or being thrown; the `finally` body always runs, with the try's own
handlers out of scope.
```ts
const trycatchImpl: FormImpl
```

### `assignRevImpl`
`value -&gt; target`: an assignment with the value on the left.
```ts
const assignRevImpl: FormImpl
```

### `simpleLetImpl`
A simple `let`: declares its bindings in the current environment (blocks do
not create scopes) and evaluates to the last binding's value.
```ts
const simpleLetImpl: FormImpl
```

### `letBlockImpl`
A `let ... in ... end`: declares its bindings like a simple `let`, then
evaluates the body in the same environment; the body is the let's value.
However, unlike a simple `let`, the variables only exist for the duration of
the body.
```ts
const letBlockImpl: FormImpl
```

### `refImpl`
`&target`: the reference the target denotes, as a plain value -- stored,
passed and returned like any other value, and never read implicitly.
```ts
const refImpl: FormImpl
```

### `derefImpl`
`*ref`: the location a reference value denotes, in the same wrapper a
location-producing form evaluates to -- so a value position reads it, and an
assignment target position writes through it.
```ts
const derefImpl: FormImpl
```

## plugin

### `default`
[ESBuild](https://esbuild.github.io) or [Bun](https://bun.com) plugin that
loads `.bk` files as their Backolon AST.
```ts
const default: BunPlugin
```

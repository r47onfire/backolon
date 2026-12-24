# Variables & Constants

## doc

### `emptyTag`
Parser for a blank tag that only serves as a flag and carries no content.
```ts
const emptyTag: DocMetadataParser
```

### `paramTag`
Parser for a param tag (pretty common) with the form `{type} name -
description` or `{type} [name=default] - description`
```ts
const paramTag: DocMetadataParser
```

### `valueWithTypeTag`
Parser for a value/returns tag (pretty common) with the form `{type} -
description`
```ts
const valueWithTypeTag: DocMetadataParser
```

### `throwsTag`
Parser for a throws tag for throwing errors
```ts
const throwsTag: DocMetadataParser
```

### `entireFirstLineTag`
Metadata parser for the func or macro tags
```ts
const entireFirstLineTag: DocMetadataParser
```

### `refNameTag`
Parser for a tag whose one word is a reference to another documented thing (a
parent rule, a base class): the author writes the plain name -- no [[...]]
needed, and scripts can still read it back with metaNameText -- and
the name is stored as a reference node, so renderers link it like any other
reference.
```ts
const refNameTag: DocMetadataParser
```

### `ALL_TAGS`
Metadata parsers for docstrings. A docstring is summary paragraphs, then a
tag tree: one top-level tag for the thing itself (func/macro per overload,
class, value), with everything about it -- parameters, returns, errors, base
class, properties -- as nested tags under it. Grammar rule docstrings need no
such tag (being on a rule already says what they document); they carry
parent/operator tags organizing them for the docs instead.
```ts
const ALL_TAGS: Record<string, DocMetadataParser>
```

## errors

### `english`
The English message strings, nested by key category.
```ts
const english: NestedCatalog<BackolonKey>
```

## obj

### `TWO_ARGS_SIG`
The signature of a callable that takes two positional arguments.
```ts
const TWO_ARGS_SIG: Signature<["a", "b"], never, [], never>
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

### `ONE_NODE_SIG`
The signature of a grammar handle: one positional parameter, `node`.
```ts
const ONE_NODE_SIG: Signature<["node"], never, [], never>
```

### `ONE_ARG_OPT_SIG`
The signature of a function with one argument but it's optional and defaults
to undefined.
```ts
const ONE_ARG_OPT_SIG: Signature<["arg"], never, [], never>
```

### `ARGUMENTS_SIG`
The signature of a raw function, called through its `__call__`: every
argument is collected into the `arguments` positional rest parameter.
```ts
const ARGUMENTS_SIG: Signature<[], "arguments", [], never>
```

### `SIGNATURE`
The key a native callable's signature is read by. Signature resolution
reduces a callable down its `__call__` chain to the native implementation at
the bottom and reads the signature from there under this symbol. From a
Backolon script's perspective, the signature can only be implicitly defined
by assigning something that implements this symbol.
```ts
const SIGNATURE: typeof SIGNATURE
```

### `Ellipsis`
```ts
let Ellipsis: EllipsisType
```

### `NotImplemented`
```ts
let NotImplemented: NotImplementedType
```

### `LAZY_ARGUMENTS_SIG`
Used by None. Every argument, positional and keyword, is lazy so a
call on a short-circuited chain evaluates nothing.
```ts
const LAZY_ARGUMENTS_SIG: Signature<[], "arguments", [], "kwargs">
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

### `OPTIONS_KEY`
The environment key a parameter's enum options are exposed under while its
argument is being processed, so an option form (`.name`) can find the mapping
it selects from.
```ts
const OPTIONS_KEY: typeof OPTIONS_KEY
```

### `THIS_KEY`
The environment key a lambda's `this` is bound under for the duration of an
invocation, so `@` forms in the body can reach it.
```ts
const THIS_KEY: typeof THIS_KEY
```

### `detectedPlatform`
The detected host information; see PlatformInfo. Computed once, at
import: a process does not change hosts. Each VM copies it (see
BackolonVM.platform), so a host patching its VM's copy does not affect
other VMs.
```ts
const detectedPlatform: PlatformInfo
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

### `exprsImpl`
Run a sequence of statement forms: all but the last are evaluated for effect,
and the last is forwarded, so the sequence's value is its last statement's.
Shared by `exprs` (a whole sequence) and `next_expr` (zero or one
statements), which differ only in how much they parse.
```ts
const exprsImpl: Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined
```

### `nextExprImpl`
One loader round: an empty statement is Ellipsis, which the loader ignores.
```ts
const nextExprImpl: Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined
```

### `regexValue`
A regex literal: an invalid pattern is a syntax error, not a panic.
```ts
const regexValue: FormImpl
```

### `nameValue`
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
then each (operator, member) link builds a member reference over the previous
link's value -- an AttrRef for a written name, an ItemRef for a
computed or numeric key. Only the last link stays a reference; the evaluation
of the whole form reads it, as with a name.
```ts
const indexingValue: FormImpl
```

### `cascadeImpl`
A cascade (`recv..section..section`): the receiver is evaluated once, each
section is evaluated against it for its effects, and the cascade's value is
the receiver itself. A `?..` link whose receiver is None skips its section
and every later one -- the receiver never changes, so the cascade is done.
```ts
const cascadeImpl: FormImpl
```

### `callImpl`
A call: evaluate the callee, then call it with the argument forms, which the
call machinery binds against its signature.
```ts
const callImpl: FormImpl
```

### `constructImpl`
`callee::(args)`: construct an instance of the callee.
```ts
const constructImpl: FormImpl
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

### `collectionCapture`
Capturing a collection pattern as a tree of references shaped like the
pattern: a list of the subpatterns' captures, or an object of them by key for
a map pattern. The mirror image of collectionDestructure.
```ts
const collectionCapture: CaptureImpl
```

### `oldAssignmentImpl`
Old-assignment (`target &lt;- value`): assign like `=`, but evaluate to what the
target held before -- for a destructuring pattern, a value shaped like the
pattern with the old values substituted in. The target is resolved once into
a tree of references, read, and then written through the same references, so
nothing written once is evaluated twice. The old value is read before the
right side is evaluated, so a right side that assigns the target itself does
not disturb it.
```ts
const oldAssignmentImpl: FormImpl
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

### `symImpl`
```ts
const symImpl: FormImpl
```

### `uniqueSymImpl`
```ts
const uniqueSymImpl: FormImpl
```

### `optionImpl`
An option (`.name`): selects one of the enum options of the parameter whose
argument is being processed -- doargs exposes the parameter's options mapping
under OPTIONS_KEY while it processes the argument -- and evaluates
the expression mapped to the name.
```ts
const optionImpl: FormImpl
```

### `thisImpl`
A this form: bare `@` is the current `this` itself, which the enclosing
lambda's invocation binds under THIS_KEY; `@name` and `@.(key)` are
references to a member of it, like an indexing, so they can be read or
assigned through. `@(key)` is the computed-key form. With no `this` in scope,
all of them are the no_this error.
```ts
const thisImpl: FormImpl
```

### `superOrBlockImpl`
A super form: `^name` is `super().name`, bare `^` the `super()` proxy itself,
and `^.name` / `^(key)` the other member forms -- the exact analogue of
thisImpl with the container taken from calling whatever `super` is in
scope with no arguments. The grammar is builtin but `super` is not:
`core:oop` injects the zero-argument `super()` into class bodies, so methods
close over it and the search continues after the defining class, exactly as
an explicit `super()` call would. With no `super` in scope it is the no_super
error; a `super` that needs arguments (the explicit `core:oop` export,
outside a method) errors from its own call. (In a parameter list `^name`
never reaches here: signature parsing claims it as a block parameter
marker.)
```ts
const superOrBlockImpl: FormImpl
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
`for pattern = iterable ... end`: the header is an assignment node whose
target is the loop pattern and whose value form is the iterable, evaluated
once. Each item is destructured into the pattern before the body runs. Lists
yield their items, strings their characters, Sets their values, and Maps
their `[key, value]` entries; the value is the last body value.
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

<!-- truncated -->

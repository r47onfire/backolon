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
const english: Record<BackolonErrorMessageKey, string>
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
(A collection with keyword items is a map; positional items among them are
not yet meaningful and are skipped.)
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

### `assignRevImpl`
`value -&gt; target`: an assignment with the value on the left.
```ts
const assignRevImpl: FormImpl
```

### `simpleLetImpl`
A simple `let`: each binding's value is destructured into its pattern,
declaring the pattern's names. A bare binding initializes to `null`.
```ts
const simpleLetImpl: FormImpl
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

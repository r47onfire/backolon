# Functions

## doc

### `firstLineRegex`
Creates a DocMetadataParser that asserts that there is tag content,
and that the first line matches the given regex. The regex match is passed to
the callback, and all remaining lines (including the rest of the first line
if the regex didn't match all of it) are passed to parseParagraphs to
form the tag description.
```ts
firstLineRegex(regex: RegExp, process: (match: RegExpExecArray) => Omit<DocMetadata, "tag" | "groups" | "description">): DocMetadataParser
```
**Parameters:**
- `regex: RegExp` — Regex to match on the first line. It should be anchored to the
  start using `^`.
- `process: (match: RegExpExecArray) => Omit<DocMetadata, "tag" | "groups" | "description">` — The callback that will be called on a successful match and
  return the partial DocMetadata.
**Returns:** `DocMetadataParser` — The new parser

### `deprecateTag`
Wraps the parser to print a warning (`console.warn()`) that the tag name is
not recommended or deprecated. The behavior is the same as the given parser
(the parameters are just passed directly).
```ts
deprecateTag(newName: string, parser: DocMetadataParser): DocMetadataParser
```
**Parameters:**
- `newName: string` — The preferred name that should be used instead
- `parser: DocMetadataParser` — The implementation of the parser
**Returns:** `DocMetadataParser` — The wrapped parser

### `parseDoc`
Parse the documentation string into Doc data
```ts
parseDoc(docstring: string, parsers: Record<string, DocMetadataParser>): Doc | undefined
```
**Parameters:**
- `docstring: string`
- `parsers: Record<string, DocMetadataParser>`
**Returns:** `Doc | undefined` — The doc data, or undefined if it didn't parse right

### `parseParagraphs`
Parses the lines and creates ordered and unordered lists for groups of lines
with bullets or number and creates paragraphs for all other lines
```ts
parseParagraphs(lines: string[]): DocNode[]
```
**Parameters:**
- `lines: string[]`
**Returns:** `DocNode[]`

### `parseHeaderAndSummary`
Parses the hiearchal metadata tags from the lines and returns the tree of
DocMetadata nodes as well as all the lines that were untagged or
tagged with `""` as the global summary
```ts
parseHeaderAndSummary(lines: string[], parsers: Record<string, DocMetadataParser>): [DocMetadata[], string[]]
```
**Parameters:**
- `lines: string[]`
- `parsers: Record<string, DocMetadataParser>`
**Returns:** `[DocMetadata[], string[]]`

### `parseInline`
Parses the inline markup of a single line into DocNodes. Supports
`**bold**`, `*italic*`, `` `code` ``, and `[[reference]]`s (optionally
`[[display#path]]` or `[[display#group:path]]`); a backslash escapes the
following character so it is treated as literal text.
```ts
parseInline(s: string): DocNode[]
```
**Parameters:**
- `s: string`
**Returns:** `DocNode[]`

## errors

### `tbAdd`
```ts
tbAdd(name: Identifier | undefined, location: Span, kind: StackEntryKind, traceback: LinkedList<StackTreeNode>): LinkedListNode<StackTreeNode>
```
**Parameters:**
- `name: Identifier | undefined`
- `location: Span`
- `kind: StackEntryKind`
- `traceback: LinkedList<StackTreeNode>`
**Returns:** `LinkedListNode<StackTreeNode>`

### `createStackLeafNode`
Creates a leaf stack tree node for a single call frame. The node's hash is
precomputed from the frame name and location so that equal frames can be
recognized (and folded together) by compressStackTree.
```ts
createStackLeafNode(name: Identifier | undefined, location: Span, kind: StackEntryKind): StackTreeNode
```
**Parameters:**
- `name: Identifier | undefined`
- `location: Span`
- `kind: StackEntryKind`
**Returns:** `StackTreeNode`

### `createStackInnerNode`
Creates an inner stack tree node representing `count` repetitions of the
given child frames, with its hash precomputed from the children's hashes.
```ts
createStackInnerNode(count: number, children: StackTreeNode[]): StackTreeNode
```
**Parameters:**
- `count: number`
- `children: StackTreeNode[]`
**Returns:** `StackTreeNode`

### `compressStackTree`
Compresses a list of stack frames by folding each run of consecutively
repeating frame patterns into a single inner node (see StackTreeNode),
recursively, so that tracebacks of deeply recursive programs stay readable.
```ts
compressStackTree(nodes: StackTreeNode[]): StackTreeNode[]
```
**Parameters:**
- `nodes: StackTreeNode[]`
**Returns:** `StackTreeNode[]`

### `formatStackTraceCompact`
Formats a stack tree as a compact string representation
```ts
formatStackTraceCompact(nodes: readonly StackTreeNode[], joiner: string): string
```
**Parameters:**
- `nodes: readonly StackTreeNode[]` — The compressed stack tree nodes
- `joiner: string` — default: `"<-"`
**Returns:** `string` — A formatted string like "foo &lt;- bar &lt;- (baz * 3) &lt;- qux"

## obj

### `bool`
```ts
bool(ctx: Context, value: any): TaskGen<boolean>
```
**Parameters:**
- `ctx: Context`
- `value: any`
**Returns:** `TaskGen<boolean>`

### `runBinaryMethod`
Runs a binary method handler on the two left and right objects, by first
trying `left.__op__(right)` and then `right.__rop__(left)` and throwing if
neither exists or returns a valid value.
```ts
runBinaryMethod(ctx: Context, op: string, left: any, right: any): Generator<PromiseLike<any>, any, any>
```
**Parameters:**
- `ctx: Context`
- `op: string`
- `left: any`
- `right: any`
**Returns:** `Generator<PromiseLike<any>, any, any>`

### `compare`
Runs a comparison: `left &lt;op&gt; right`.

A comparison's reflected form is the mirrored method on the right operand
(`__gt__` for `__lt__`, `__eq__` for itself), and it goes first when the
right operand's type is a subclass of the left's.
```ts
compare(ctx: Context, left: any, right: any, op: ComparisonOp): TaskGen<boolean>
```
**Parameters:**
- `ctx: Context`
- `left: any`
- `right: any`
- `op: ComparisonOp`
**Returns:** `TaskGen<boolean>`

### `nodeToRef`
Evaluate a target form and return the reference it denotes: the form is
evaluated whitelisting every wrapper, and the result must denote a reference
(see Ref). Anything else is not an assignment target.
```ts
nodeToRef(ctx: Context, targetNode: CSTNode<any>): TaskGen<Ref>
```
**Parameters:**
- `ctx: Context`
- `targetNode: CSTNode<any>`
**Returns:** `TaskGen<Ref>`

### `directAssign`
Assign the right-hand side form to a target form: evaluate the target,
convert it to a Ref, and then set it.
```ts
directAssign(ctx: Context, targetNode: CSTNode<any>, valueNode: CSTNode<any>): TaskGen<any>
```
**Parameters:**
- `ctx: Context`
- `targetNode: CSTNode<any>`
- `valueNode: CSTNode<any>`
**Returns:** `TaskGen<any>` — The assigned value.

### `isWrapper`
Whether a value is a wrapper: it carries both a **tag** property and an
**unwrap**. The tag is a plain property, never computed, so probing a value
for wrapper-ness does not run code.
```ts
isWrapper(x: unknown): x is Wrapper
```
**Parameters:**
- `x: unknown`
**Returns:** `x is Wrapper`

## runtime

### `makeBlock`
Wrap one or more unevaluated forms as a block: a callable that evaluates them
in order, in the environment they were written in, and returns the last one's
value.
```ts
makeBlock(forms: CSTNode<any>[], closureEnv: Env): Builtin<Signature<[], "injected", [], never>, any>
```
**Parameters:**
- `forms: CSTNode<any>[]`
- `closureEnv: Env`
**Returns:** `Builtin<Signature<[], "injected", [], never>, any>`

### `callValue`
```ts
callValue<P, R>(ctx: Context, f: Callable<P, R> | undefined, thisArg: any, args: CSTNode<any>[], computed?: false): TaskGen<R>
```
**Parameters:**
- `ctx: Context`
- `f: Callable<P, R> | undefined`
- `thisArg: any`
- `args: CSTNode<any>[]`
- `computed: false` (optional)
**Returns:** `TaskGen<R>`
**Overloads:**
```ts
callValue<P, R>(ctx: Context, f: Callable<P, R> | undefined, thisArg: any, args: any[], computed: true): TaskGen<R>
```

### `toNativeCallable`
Determine a callable's implementation by following the `__call__` chain down
to the native implementation at the bottom (a NativelyCallable).
Everything callable bottoms out at such an implementation, and the bottom is
the one place that knows how the call is bound; layers in between declare
nothing.
```ts
toNativeCallable<P>(ctx: Context, callee: Callable<P, any>, thisArg: any): TaskGen<[NativelyCallable<P, unknown>, unknown, P]>
```
**Parameters:**
- `ctx: Context`
- `callee: Callable<P, any>`
- `thisArg: any`
**Returns:** `TaskGen<[NativelyCallable<P, unknown>, unknown, P]>`

### `doargs`
Bind a call's given arguments against the callee's signature and return the
bound values in signature order. Given arguments are processed one by one
according to their parameter's kind; defaults fill whatever is left.
```ts
doargs<P>(ctx: Context, sig: P, args: CSTNode<any>[], computed?: false): TaskGen<any[]>
```
**Parameters:**
- `ctx: Context`
- `sig: P`
- `args: CSTNode<any>[]`
- `computed: false` (optional)
**Returns:** `TaskGen<any[]>`
**See:** Signature
**Overloads:**
```ts
doargs<P>(ctx: Context, sig: P, args: any[], computed: true): TaskGen<any[]>
```

### `gensym`
Returns a new unique symbol with a unique number description (to
differentiate it in printouts).
```ts
gensym(s: string): symbol
```
**Parameters:**
- `s: string` — default: `"$gensym"`
**Returns:** `symbol`

## runtime/builtins

### `destructure`
Distribute an already-evaluated value into an assignment target.

If the target's grammar entry has a `destructure` hook, the hook decides how
the value's parts correspond to the target's subpatterns (a collection
pattern, say), recursing into this function for each subpattern. A target
with no hook is a single location: it is resolved to a reference and the
whole value is written through it.
```ts
destructure(ctx: Context, assignmentTarget: CSTNode<any>, assignedValue: any, create: boolean): TaskGen<any>
```
**Parameters:**
- `ctx: Context` — The context the assignment is occurring in; new variables are
  declared in its environment (if `create` is true).
- `assignmentTarget: CSTNode<any>` — The CST node of the expression being assigned.
- `assignedValue: any` — The value to assign.
- `create: boolean` — True if this is a declaration (i.e. the `let` keyword), which
  declares name leaves in `env` instead of writing through them.
**Returns:** `TaskGen<any>`

### `assignOrDestructure`
Assign a right-hand side form to a target form (a plain assignment, in either
direction). This is the one place the two assignment mechanisms meet: a
target whose grammar entry has a `destructure` hook is a composite pattern,
so the value is evaluated and distributed into it; any other target is a
single location, assigned through its reference's `__set__`, which receives
the value form unevaluated.
```ts
assignOrDestructure(ctx: Context, targetNode: CSTNode<any>, valueNode: CSTNode<any>): TaskGen<any>
```
**Parameters:**
- `ctx: Context`
- `targetNode: CSTNode<any>`
- `valueNode: CSTNode<any>`
**Returns:** `TaskGen<any>`

### `stringValue`
The run implementation shared by both string forms: the parts, each evaluated
to the string it stands for, concatenated. The result is cached when every
part is pure -- a string with an interpolation in it is not, so it is
recomputed, and its interpolations re-evaluated, every time it is evaluated.
```ts
stringValue(ctx: Context, node: CSTNode<any>): TaskGen<string>
```
**Parameters:**
- `ctx: Context`
- `node: CSTNode<any>`
**Returns:** `TaskGen<string>`

### `numberValue`
The run implementation for `number`: the value of its one part, cached the
same way as a string's -- every number part is pure, so a number literal is a
constant.
```ts
numberValue(ctx: Context, node: CSTNode<any>): TaskGen<number | bigint>
```
**Parameters:**
- `ctx: Context`
- `node: CSTNode<any>`
**Returns:** `TaskGen<number | bigint>`

### `makeFormFunc`
Build a run handler from its implementation. The implementation receives the
form as a CSTNode; the call machinery delivers arguments as unknown values,
so the narrowing to a node happens here, once.
```ts
makeFormFunc(impl: (ctx: Context, node: CSTNode<any>) => TaskGen<any>): Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined
```
**Parameters:**
- `impl: (ctx: Context, node: CSTNode<any>) => TaskGen<any>`
**Returns:** `Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined`

### `leafText`
The text a leaf form wraps: a name's identifier, a number's digits, a string
part's characters -- always the leaf's one text child.
```ts
leafText(__namedParameters: CSTNode<any>): string
```
**Parameters:**
- `__namedParameters: CSTNode<any>`
**Returns:** `string`

### `allPartsPure`
Whether every part of `node` is marked pure in the grammar.
```ts
allPartsPure(task: Task, node: CSTNode<any>): boolean
```
**Parameters:**
- `task: Task`
- `node: CSTNode<any>`
**Returns:** `boolean`

### `integerValue`
The exact value of an integer literal's digits in the given base.
```ts
integerValue(digits: string, base: number): number | bigint
```
**Parameters:**
- `digits: string`
- `base: number`
**Returns:** `number | bigint`

### `decimalValue`
The value of a decimal literal: computed exactly, like an integer, when the
literal's exact value is an integer in range; the nearest double otherwise.
```ts
decimalValue(text: string): number | bigint
```
**Parameters:**
- `text: string`
**Returns:** `number | bigint`

### `makeDestructureFunc`
Build a destructure handler from its implementation, the way
makeFormFunc builds a run handler.
```ts
makeDestructureFunc(impl: DestructureImpl): Callable<Signature<["node", "value", "create"], never, [], never>, any> | undefined
```
**Parameters:**
- `impl: DestructureImpl`
**Returns:** `Callable<Signature<["node", "value", "create"], never, [], never>, any> | undefined`

### `makeAugmentedAssignment`
A ready run handler for an assignment operator node.
```ts
makeAugmentedAssignment(op: string): Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined
```
**Parameters:**
- `op: string`
**Returns:** `Callable<Signature<["node"], Identifier, Identifier[], Identifier>, any> | undefined`

## runtime/modules

### `loadModuleText`
Parse `text` as the body of `module` and evaluate it in the module's own
environment. This is the one place source text becomes a running module:
BackolonSourceModuleLoader calls it with text a finder fetched, and
BackolonVM.startThread calls it with text supplied directly (a REPL
entry, a /command's code).
```ts
loadModuleText(ctx: Context, module: Module, url: URL, text: string): TaskGen<void>
```
**Parameters:**
- `ctx: Context`
- `module: Module`
- `url: URL`
- `text: string`
**Returns:** `TaskGen<void>`

## utils

### `isIdentifier`
Type guard for Identifier.
```ts
isIdentifier(x: unknown): x is Identifier
```
**Parameters:**
- `x: unknown`
**Returns:** `x is Identifier`

### `objectEntries`
Like `Object.entries(x)` but includes own symbol properties as well (it uses
`Reflect.ownKeys()`)
```ts
objectEntries<T>(x: Record<Identifier, T>): [Identifier, T][]
```
**Parameters:**
- `x: Record<Identifier, T>`
**Returns:** `[Identifier, T][]`

### `objectValues`
Like `Object.values(x)` but includes values of own symbol properties as well
(it uses `Reflect.ownKeys()`)
```ts
objectValues<T>(x: Record<Identifier, T>): T[]
```
**Parameters:**
- `x: Record<Identifier, T>`
**Returns:** `T[]`

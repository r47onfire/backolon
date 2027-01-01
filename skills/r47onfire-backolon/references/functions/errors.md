# Functions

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

### `nameStackEntryKind`
```ts
nameStackEntryKind(item: StackTreeNode & { leaf: true }): string
```
**Parameters:**
- `item: StackTreeNode & { leaf: true }`
**Returns:** `string`

### `formatStackTraceCompact`
Formats a stack tree as a compact string representation
```ts
formatStackTraceCompact(nodes: readonly StackTreeNode[], joiner: string): string
```
**Parameters:**
- `nodes: readonly StackTreeNode[]` — The compressed stack tree nodes
- `joiner: string` — default: `"<-"`
**Returns:** `string` — A formatted string like "foo &lt;- bar &lt;- (baz * 3) &lt;- qux"

### `sourceSnippet`
The source line a span points at, with a caret line underlining the span
within that line, if `sources` has the span's file. A span running past the
end of its first line is underlined to the end of the line.
```ts
sourceSnippet(sources: Readonly<SourceMap>, location: Span): { line: string; carets: string } | undefined
```
**Parameters:**
- `sources: Readonly<SourceMap>`
- `location: Span`
**Returns:** `{ line: string; carets: string } | undefined`

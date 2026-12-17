# Functions

## parse

### `parseBackolon`
Parse Backolon source (with the given, possibly patched, grammar) into a CST.
This is parseToCST but translating a PathologicalError into a
BSyntaxError carrying the budget message. Ordinary syntax errors still
come back as BAD nodes in the CST, to be raised when evaluation reaches
them.
```ts
parseBackolon<R>(text: string, filename: Readonly<URL>, startIndex: number, startRule: R, grammar: Grammar<R>, recoverNodeType: R, errorType: R, memo: Memo<R>, options?: ParseOptions): CSTNode<R>
```
**Parameters:**
- `text: string`
- `filename: Readonly<URL>`
- `startIndex: number`
- `startRule: R`
- `grammar: Grammar<R>`
- `recoverNodeType: R`
- `errorType: R` — default: `...`
- `memo: Memo<R>` — default: `{}`
- `options: ParseOptions` (optional)
**Returns:** `CSTNode<R>`

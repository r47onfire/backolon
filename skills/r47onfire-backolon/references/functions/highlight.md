# Functions

## highlight

### `highlightSpans`
Syntax-highlight Backolon source by parsing it and collecting the CST nodes
the grammar tagged (keyword, string, comment, ...). Spans nest or are
disjoint, never partially overlap -- they come from a tree -- and untagged
gaps between them are whitespace or unparseable text, so this also works on
incomplete code, e.g. in the REPL. Pass a patched grammar to highlight code
written against it.
```ts
highlightSpans(source: string, grammar: Grammar<keyof typeof backolonGrammar>): HighlightSpan[]
```
**Parameters:**
- `source: string`
- `grammar: Grammar<keyof typeof backolonGrammar>` — default: `backolonGrammar`
**Returns:** `HighlightSpan[]`

### `highlightToHTML`
Highlight Backolon source as HTML: each tagged span becomes `&lt;span
class="token TAG"&gt;`, the class convention Prism themes style, so the existing
theme covers most tags and the rest can be themed in CSS.
```ts
highlightToHTML(source: string, grammar?: Readonly<Record<string, { def: GrammarCombinator<string, never>; params?: undefined } | ParameterizedRule<string, any>>>): string
```
**Parameters:**
- `source: string`
- `grammar: Readonly<Record<string, { def: GrammarCombinator<string, never>; params?: undefined } | ParameterizedRule<string, any>>>` (optional)
**Returns:** `string`

# Functions

## doc

### `firstLineRegex`
Creates a DocMetadataParser that asserts that there is tag content,
and that the first line matches the given regex. The regex match is passed to
the callback, and all remaining lines (including the rest of the first line
if the regex didn't match all of it) are passed to parseParagraphs to
form the tag description.
```ts
firstLineRegex(regex: RegExp, process: (match: RegExpExecArray) => Omit<DocMetadata, "tag" | "default" | "groups" | "description" | "type"> & { type?: string; default?: string }): DocMetadataParser
```
**Parameters:**
- `regex: RegExp` — Regex to match on the first line. It should be anchored to the
  start using `^`.
- `process: (match: RegExpExecArray) => Omit<DocMetadata, "tag" | "default" | "groups" | "description" | "type"> & { type?: string; default?: string }` — The callback that will be called on a successful match and
  return the partial DocMetadata.
**Returns:** `DocMetadataParser` — The new parser

### `oneWordTag`
Metadata parser for the parent tag on a grammar rule: the name of the rule
this one nests under in the documentation's semantic tree, plus whether this
rule's own entry starts open or closed there. It means nothing at runtime; it
only organizes the docs.
```ts
oneWordTag(wordRegex: RegExp): DocMetadataParser
```
**Parameters:**
- `wordRegex: RegExp` — default: `...`
**Returns:** `DocMetadataParser`

### `metaNameText`
The plain-text name of a tag, whether it was stored as a string or as a
reference node. Undefined for tags with no name (or a signature name).
```ts
metaNameText(meta: DocMetadata): string | undefined
```
**Parameters:**
- `meta: DocMetadata`
**Returns:** `string | undefined`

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
`**bold**`, `*italic*`, wiki-style `''code''` (a single `'` is literal, so
apostrophes are fine, and a backtick is literal too since they are used for
macro parameters, as in `` `name ``), `[[reference]]`s (optionally
`[[display#path]]`, where path is a full dotted anchor like
`core:builtins.__grammar__.while`), and Markdown-style external links
`[display](url)` -- the display is itself inline markup, rendered as normal
text rather than code like a reference. A backslash escapes the following
character so it is treated as literal text. Parentheses in a link URL may
nest if balanced; an unbalanced one should be percent-encoded (`%28`/`%29`),
as should `]]` in a reference path (`%5D%5D`).
```ts
parseInline(s: string): DocNode[]
```
**Parameters:**
- `s: string`
**Returns:** `DocNode[]`

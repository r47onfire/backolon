# Functions

## runtime/modules

### `loadModuleText`
Parse `text` as the body of `module` and evaluate it in the module's own
environment, one statement at a time. A statement that changes the grammar
(see useBuiltin) affects the parsing of every statement after it in
the same file, but only in that file as parser state is module-scoped.
```ts
loadModuleText(ctx: Context, module: Module, url: URL, text: string): TaskGen<void>
```
**Parameters:**
- `ctx: Context`
- `module: Module`
- `url: URL`
- `text: string`
**Returns:** `TaskGen<void>`

### `currentModule`
The module the calling code lexically belongs to, if any.
```ts
currentModule(ctx: Context): Module | undefined
```
**Parameters:**
- `ctx: Context`
**Returns:** `Module | undefined`

### `describeAltSelector`
A selector in the short form used in error messages.
```ts
describeAltSelector(sel: AltSelector): string
```
**Parameters:**
- `sel: AltSelector`
**Returns:** `string`

### `applyGrammarPatches`
Apply a list of patch operations to a grammar, producing a new one. The
engine itself lives in Nebula (applyNebulaPatches); this wrapper only
translates its GrammarPatchErrors into Backolon errors.
```ts
applyGrammarPatches<R>(grammar: Grammar<R, BackolonGrammarHooks>, ops: readonly PatchOp[]): Grammar<R, BackolonGrammarHooks>
```
**Parameters:**
- `grammar: Grammar<R, BackolonGrammarHooks>`
- `ops: readonly PatchOp[]`
**Returns:** `Grammar<R, BackolonGrammarHooks>`

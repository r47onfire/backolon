# Functions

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

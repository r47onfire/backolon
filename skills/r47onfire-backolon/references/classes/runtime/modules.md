# Classes

## runtime/modules

### `Finder`
A source of module files for a particular kind of URL (a filesystem, an HTTP
host, an in-memory map, ...).

Importer asks each registered `Finder` to match a URL; the
first non-undefined result becomes responsible for fetching that URL's
contents through the `get*` methods.
```ts
constructor(): Finder
```
**Properties:**
- `resolver: NamespaceResolver`
**Methods:**
- `match(url: URL): Finder | undefined` — Returns the finder that serves `url` (usually `this`), or undefined if
this finder doesn't handle URLs like it.
- `stat(ctx: Context, url: URL): TaskGen<boolean>` — Whether a file exists at `url`.
- `getBytes(ctx: Context, path: URL): TaskGen<Uint8Array<ArrayBufferLike>>` — The raw bytes of the file at `path`. The base implementation just throws;
finders override the fetch methods for the URLs they serve.
- `getText(ctx: Context, path: URL): TaskGen<string>` — The file at `path`, decoded as UTF-8 text.
- `getJSON(ctx: Context, path: URL): TaskGen<CSTNode<any>>` — The file at `path`, parsed as JSON.
- `getImport(ctx: Context, path: URL): TaskGen<JSModule>` — The file at `path`, imported as a Javascript module. By default, this
`import()`s the given URL directly, without going through other methods,
and relies on the Javascript engine's ability to find and load the file.

### `Importer`
Coordinates the whole module-loading pipeline: a Resolver expands an
import specifier into candidate URLs, Finders fetch the winning
candidate's contents, and a Loader turns those contents into a running
Module in the VM.
```ts
constructor(resolver: Resolver, finders: Finder[], loaders: Loader[]): Importer
```
**Properties:**
- `resolver: Resolver`
- `finders: Finder[]`
- `loaders: Loader[]`
**Methods:**
- `loadModule(ctx: Context, parent: Module | null, path: URL, asMain: boolean): TaskGen<Module>` — Pushes the required opcodes to the stack to load the module at the given
URL and leave the Module on the stack.
- `getBytes(ctx: Context, path: URL): TaskGen<Uint8Array<ArrayBufferLike>>` — The raw bytes of the file at `path`, via the matching finder.
- `getText(ctx: Context, path: URL): TaskGen<string>` — The file at `path` as text, via the matching finder.
- `getJSON(ctx: Context, path: URL): TaskGen<CSTNode<any>>` — The file at `path`, parsed from whatever format, into a CST node
- `getImport(ctx: Context, path: URL): TaskGen<JSModule>` — The file at `path`, imported as a JS module, via the matching finder.

### `Loader`
Object whose job it is to download or open the file and then load its
contents into a module object.
```ts
constructor(): Loader
```
**Methods:**
- `match(url: URL): Loader | undefined` — Returns itself or another loader that will load the module via its
load implementation, or undefined if this loader doesn't know how
to load this URL.
- `load(ctx: Context, module: Module, url: URL, importer: Importer): TaskGen<void>` — Called when this loader has been selected to load the given URL into the
given Module. Should push opcodes to do so.

### `JavascriptModuleLoader`
Loader that handles loading the Javascript modules via `import()`.
*extends `Loader`*
```ts
constructor(): JavascriptModuleLoader
```
**Methods:**
- `match(url: URL): Loader | undefined` — Returns itself or another loader that will load the module via its
load implementation, or undefined if this loader doesn't know how
to load this URL.
- `load(ctx: Context, module: Module, url: URL, importer: Importer): Generator<PromiseLike<any> | Yielded, void, any>` — Called when this loader has been selected to load the given URL into the
given Module. Should push opcodes to do so.

### `JSONModuleLoader`
Loader that handles loading compiled / pre-parsed JSON modules
*extends `Loader`*
```ts
constructor(): JSONModuleLoader
```
**Methods:**
- `match(url: URL): Loader | undefined` — Returns itself or another loader that will load the module via its
load implementation, or undefined if this loader doesn't know how
to load this URL.
- `load(ctx: Context, module: Module, url: URL, importer: Importer): Generator<PromiseLike<any> | Yielded, any, any>` — Called when this loader has been selected to load the given URL into the
given Module. Should push opcodes to do so.

### `BackolonSourceModuleLoader`
Loader that handles loading Backolon source code
*extends `Loader`*
```ts
constructor(): BackolonSourceModuleLoader
```
**Methods:**
- `match(url: URL): Loader | undefined` — Returns itself or another loader that will load the module via its
load implementation, or undefined if this loader doesn't know how
to load this URL.
- `load(ctx: Context, module: Module, url: URL, importer: Importer): Generator<PromiseLike<any> | Yielded, void, any>` — Called when this loader has been selected to load the given URL into the
given Module. Should push opcodes to do so.

### `Module`
A Backolon module: one loaded (or still loading) source file, with its own
global environment, its identity URL, and its named exports. Modules are
created and cached by BackolonVM.createAndCacheModule.
*extends `Env`*
*implements `HasRepr`*
```ts
constructor(builtins: Env[], id: URL, parent: Module | null): Module
```
**Properties:**
- `patches: PatchOp[]` — The grammar patches this module declares, in declaration order. Importing
a module only records them; a task applies them explicitly (see
includeSyntax), which actually changes the grammar for that
task.
- `docs: Map<Identifier, string>` — Docstrings for this module's members that do not carry their own
Documented.__doc__ -- plain values cannot hold a property, and
frozen or host-owned values should not be mutated -- recorded by
moduleHelper. Callable members carry their docstring on
themselves instead; this map is only for the rest.
- `exports: Set<Identifier>` — Names exported from this module: export calls add to it, and
moduleHelper seeds it for host modules (default: every native
binding). Default: some of the reserved dunders.
- `__getattribute__: Builtin<Signature<["arg"], never, [], never>, any>` — Member access from outside checks the export list.
- `parent: Module | null` — This is used to detect and throw a "circular import!" error when
attempting to do something (access properties, etc) of a module when it's
not finished loading.
- `id: URL`
- `__repr__: Builtin<Signature<[], never, [], never>, string>` — The unambiguous form of the value, as `repr()` returns it. Container
implementations format their elements by calling `repr()` back, so shared
and cyclic structure gets datum labels.
- `constants: Set<Identifier>` — Names defined as constants in this scope; set refuses to change
them
- `unshadowables: Set<Identifier>` — Names defined as unshadowable in this scope; addG refuses to
shadow them
- `watchers: Map<Identifier, RemovableSet<Callable<Signature<[], never, [], never>, void>>>` — Handler blocks registered with watch, by variable name. The
handlers run (in the environment where the variable lives) whenever the
variable is assigned.
- `__getattr__: Builtin<Signature<["arg"], never, [], never>, any>` — Member access on an environment looks up the bindings, following
inheritance.
- `__setattr__: Builtin<Signature<["a", "b"], never, [], never>, any>`
- `__getitem__: Builtin<Signature<["arg"], never, [], never>, any>`
- `__setitem__: Builtin<Signature<["a", "b"], never, [], never>, any>`
- `__delattr__: Builtin<Signature<["arg"], never, [], never>, void>`
- `__delitem__: Builtin<Signature<["arg"], never, [], never>, void>`
- `__contains__: Builtin<Signature<["arg"], never, [], never>, boolean>`
- `parents: readonly Env[]` — Parent environments searched after this one, in order
- `bindings: Map<Identifier, any>` — The bindings defined directly in this scope
**Methods:**
- `isExported(name: Identifier): boolean` — Whether name may be read from outside this module.
- `export(names: Iterable<Identifier>): void` — Record export() declarations.
- `includeSyntax(module: Module): void` — Apply another module's recorded grammar patches to this one.
- `find(name: Identifier): Env | undefined` — Returns the Env in which the given variable is defined.
- `watch(name: Identifier, handler: Callable<Signature<[], never, [], never>, void>): () => void` — Registers a handler block to be run whenever the named variable is
assigned in this environment (reactive `always`-style watchers). Returns
a handle that removes the watcher when called.
- `getC(name: Identifier): [value: any, exists: boolean]` — Look up the value, and return its value and whether it exists or not
- `get(name: Identifier): any` — Look up the value, and return its value, or undefined if it doesn't exist
(although undefined may itself be a valid value, so to check if it really
exists, use getC or has.)
- `has(name: Identifier): boolean` — True if this value exists in here or any parent.
- `addG(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any> | Yielded, any, any>` — Defines the value in this scope. Note: bailing on trying to redefine a
constant is not checked here. Only unshadowables is checked
here.
- `add(name: Identifier, value: any): void` — Like addG, but doesn't do any error checking at all.
- `constG(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any> | Yielded, void, any>` — Defines the constant in this scope (always succeeds). Note: bailing on
trying to reassign a constant is not checked here.
- `const(name: Identifier, value: any): void` — Like constG, but doesn't do any error checking at all.
- `reserveG(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any> | Yielded, void, any>` — Defines the constant in this scope that can't be shadowed (always
succeeds). Note: Note: bailing on trying to reassign a constant is not
checked here.
- `reserve(name: Identifier, value: any): void` — Like reserveG, but doesn't do any error checking at all.
- `set(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any> | Yielded, any, any>` — Finds the scope in which this value is defined, and sets it there. If
there are watchers defined for the value, it runs those too.
- `delete(name: Identifier, ctx: Context): Generator<PromiseLike<any> | Yielded, any, any>` — Removes the named binding from the scope that defines it. Constants
(including unshadowables) cannot be removed.

### `LazyBuiltinModule`
A builtin module whose Backolon body is loaded lazily: the native bindings
are installed up front by the Javascript bundle, but the body -- supplied as
a thunk returning its parsed CST, the shape the .bk plugin's lazy exports
take -- is only called for and run the first time the module is imported.
That allows split TS+Backolon modules, and pure-Backolon ones (no native
bindings at all), without paying to deserialize or run bodies nobody
imports.

Bindings the body defines become constants, like the native ones. If the body
throws, the module stays unloaded and a later import retries from the thunk
(bindings defined before the throw remain).
*extends `Module`*
```ts
constructor(builtins: Env[], id: URL, parent: Module | null, loadBody?: () => CSTNode<any>): LazyBuiltinModule
```
*Inherits 19 properties from `Module` — see [`Module`](../module.md)*
**Methods:**
- `ensureLoaded(ctx: Context): TaskGen<void>` — Run the body if it has not run yet. Called by the importer on first
import; re-entering while the body is running (the body importing itself,
directly or through a chain the importer did not catch) is a circular
import.
- `isExported(name: Identifier): boolean` — Whether name may be read from outside this module.
- `export(names: Iterable<Identifier>): void` — Record export() declarations.
- `includeSyntax(module: Module): void` — Apply another module's recorded grammar patches to this one.
- `find(name: Identifier): Env | undefined` — Returns the Env in which the given variable is defined.
- `watch(name: Identifier, handler: Callable<Signature<[], never, [], never>, void>): () => void` — Registers a handler block to be run whenever the named variable is
assigned in this environment (reactive `always`-style watchers). Returns
a handle that removes the watcher when called.
- `getC(name: Identifier): [value: any, exists: boolean]` — Look up the value, and return its value and whether it exists or not
- `get(name: Identifier): any` — Look up the value, and return its value, or undefined if it doesn't exist
(although undefined may itself be a valid value, so to check if it really
exists, use getC or has.)
- `has(name: Identifier): boolean` — True if this value exists in here or any parent.
- `addG(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any> | Yielded, any, any>` — Defines the value in this scope. Note: bailing on trying to redefine a
constant is not checked here. Only unshadowables is checked
here.
- `add(name: Identifier, value: any): void` — Like addG, but doesn't do any error checking at all.
- `constG(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any> | Yielded, void, any>` — Defines the constant in this scope (always succeeds). Note: bailing on
trying to reassign a constant is not checked here.
- `const(name: Identifier, value: any): void` — Like constG, but doesn't do any error checking at all.
- `reserveG(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any> | Yielded, void, any>` — Defines the constant in this scope that can't be shadowed (always
succeeds). Note: Note: bailing on trying to reassign a constant is not
checked here.
- `reserve(name: Identifier, value: any): void` — Like reserveG, but doesn't do any error checking at all.
- `set(name: Identifier, value: any, ctx: Context): Generator<PromiseLike<any> | Yielded, any, any>` — Finds the scope in which this value is defined, and sets it there. If
there are watchers defined for the value, it runs those too.
- `delete(name: Identifier, ctx: Context): Generator<PromiseLike<any> | Yielded, any, any>` — Removes the named binding from the scope that defines it. Constants
(including unshadowables) cannot be removed.

### `Resolver`
Strategy for turning an import specifier into candidate file URLs.
Implementations yield candidates in preference order; the importer uses the
first one the finder can actually read.
```ts
constructor(): Resolver
```
**Methods:**
- `resolve(path: URL): Generator<URL, void, void>` — Resolves the module specifier to a concrete file or files (e.g. if the
given import had no extension, one must be chosen based on what files
exist).

### `IndexResolver`
The default resolver: yields the path as-is, then with each known module-file
extension appended, then as a directory containing an `index` file with each
extension. The importer uses the first candidate that actually exists.
*extends `Resolver`*
```ts
constructor(): IndexResolver
```
**Methods:**
- `resolve(path: URL): Generator<URL, void, unknown>` — Resolves the module specifier to a concrete file or files (e.g. if the
given import had no extension, one must be chosen based on what files
exist).

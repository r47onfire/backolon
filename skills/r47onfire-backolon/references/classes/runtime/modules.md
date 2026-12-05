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
**Methods:**
- `match(url: URL): Finder | undefined` — Returns the finder that serves `url` (usually `this`), or undefined if
this finder doesn't handle URLs like it.
- `stat(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, url: URL): TaskGen<boolean>` — Whether a file exists at `url`.
- `getBytes(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, path: URL): TaskGen<Uint8Array<ArrayBufferLike>>` — The raw bytes of the file at `path`. The base implementation just throws;
finders override the fetch methods for the URLs they serve.
- `getText(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, path: URL): TaskGen<string>` — The file at `path`, decoded as UTF-8 text.
- `getJSON(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, path: URL): TaskGen<CSTNode<any>>` — The file at `path`, parsed as JSON.
- `getImport(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, path: URL): TaskGen<JSModule>` — The file at `path`, imported as a Javascript module. By default, this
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
- `loadModule(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, parent: Module | null, path: URL, asMain: boolean): TaskGen<Module>` — Pushes the required opcodes to the stack to load the module at the given
URL and leave the Module on the stack.
- `getBytes(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, path: URL): TaskGen<Uint8Array<ArrayBufferLike>>` — The raw bytes of the file at `path`, via the matching finder.
- `getText(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, path: URL): TaskGen<string>` — The file at `path` as text, via the matching finder.
- `getJSON(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, path: URL): TaskGen<CSTNode<any>>` — The file at `path`, parsed as JSON, via the matching finder.
- `getImport(task: Task, env: Env, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, path: URL): TaskGen<JSModule>` — The file at `path`, imported as a JS module, via the matching finder.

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
- `load(task: Task, env: Env, module: Module, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, url: URL, importer: Importer): TaskGen<void>` — Called when this loader has been selected to load the given URL into the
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
- `load(task: Task, env: Env, module: Module, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, url: URL, importer: Importer): Generator<PromiseLike<any>, void, any>` — Called when this loader has been selected to load the given URL into the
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
- `load(task: Task, env: Env, module: Module, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>, url: URL, importer: Importer): Generator<PromiseLike<any>, void, any>` — Called when this loader has been selected to load the given URL into the
given Module. Should push opcodes to do so.

### `Module`
A Backolon module: one loaded (or still loading) source file, with its own
global environment, its identity URL, and its named exports. Modules are
created and cached by BackolonVM.createAndCacheModule.
*extends `Env`*
```ts
constructor(builtins: Env[], id: URL, parent: Module | null): Module
```
**Properties:**
- `parent: Module | null` — This is used to detect and throw a "circular import!" error when
attempting to do something (access properties, etc) of a module when it's
not finished loading, as well as to avoid loading it when it's already
loaded
- `id: URL`
- `constants: Set<Identifier>` — Names defined as constants in this scope; set refuses to change
them
- `unshadowables: Set<Identifier>` — Names defined as unshadowable in this scope; add refuses to shadow
them
- `watchers: Map<Identifier, RemovableSet<Callable<Signature<[], never, [], never>, void>>>` — Handler blocks registered with watch, by variable name. The
handlers run (in the environment where the variable lives) whenever the
variable is assigned.
- `parents: readonly Env[]` — Parent environments searched after this one, in order
- `bindings: Map<Identifier, any>` — The bindings defined directly in this scope
**Methods:**
- `find(name: Identifier): Env | undefined` — Returns the Env in which the given variable is defined.
- `watch(name: Identifier, handler: Callable<Signature<[], never, [], never>, void>): () => void` — Registers a handler block to be run whenever the named variable is
assigned in this environment (reactive `always`-style watchers). Returns
a handle that removes the watcher when called.
- `get(name: Identifier): [value: any, exists: boolean]` — Look up the value, and return its value and whether it exists or not
- `add(name: Identifier, value: any, task: Task, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>): Generator<PromiseLike<any>, any, any>` — Defines the value in this scope. Note: bailing on trying to redefine a
constant is not checked here. Only unshadowables is checked
here.
- `addFast(name: Identifier, value: any): void` — Like add, but doesn't do any error checking at all.
- `addConst(name: Identifier, value: any, task: Task, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>): Generator<PromiseLike<any>, void, any>` — Defines the constant in this scope (always succeeds). Note: bailing on
trying to reassign a constant is not checked here.
- `addConstFast(name: Identifier, value: any): void` — Like addConst, but doesn't do any error checking at all.
- `addUnshadowableConst(name: Identifier, value: any, task: Task, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>): Generator<PromiseLike<any>, void, any>` — Defines the constant in this scope that can't be shadowed (always
succeeds). Note: Note: bailing on trying to reassign a constant is not
checked here.
- `addUnshadowableFast(name: Identifier, value: any): void` — Like addUnshadowableConst, but doesn't do any error checking at
all.
- `set(name: Identifier, value: any, task: Task, traceback: LinkedList<StackTreeNode>, handlers: LinkedList<TryCatchHandler>): Generator<PromiseLike<any>, any, any>` — Finds the scope in which this value is defined, and sets it there. If
there are watchers defined for the value, it runs those too.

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

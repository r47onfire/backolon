# Backolon JavaScript API

This is the TypeScript API reference for embedding Backolon -- a simple,
homoiconic scripting language whose grammar modules can extend at runtime -- in
a JavaScript or TypeScript host. If you are looking for the language itself
rather than the host API, start with the [language docs](/docs/) or try the
[browser REPL](/repl/).

## Start here

The [Embedding Backolon](/js/documents/embedding.html) guide is the tour of how
the pieces fit together, with complete worked examples. The short version:
subclass {@link backolon!BackolonVM | BackolonVM}, implement its two I/O hooks
(`printhook` for the `print` builtin and `inputhook` for `input`), and hand it
an {@link backolon!Importer | Importer} that knows where module files come from:

```ts
import {
    BackolonVM,
    Context,
    Importer,
    IndexResolver,
    type TaskGen,
} from "@r47onfire/backolon";

class ConsoleVM extends BackolonVM {
    *printhook(ctx: Context, items: unknown[]): TaskGen<void> {
        console.log(...items);
    }
    *inputhook(ctx: Context, prompt?: unknown): TaskGen<string> {
        return "";
    }
}

const vm = new ConsoleVM(new Importer(new IndexResolver(), []));
const task = vm.startThread(new URL("main.bk"), 'print "Hello, World!"');
await vm.waitForAll();
```

## The main entry points

- {@link backolon!BackolonVM | BackolonVM} -- the interpreter. Subclass it, then
  run code with `vm.evalText(...)` (source text, statement at a time),
  `vm.startThread(...)` (load a module as a main module), or the lower-level
  `vm.eval` / `vm.call` and their {@link backolon!Async | Async} variants. It is
  also an event dispatcher for audit events (`vm.on(...)`,
  `vm.addAuditHook(...)`).
- {@link backolon!Importer | Importer}, {@link backolon!Resolver | Resolver} /
  {@link backolon!IndexResolver | IndexResolver}, {@link backolon!Finder |
  Finder}, {@link backolon!Loader | Loader} -- where modules come from:
  resolving an import specifier to candidate URLs, fetching their contents, and
  turning them into running modules (`.bk` source, pre-parsed `.bk.json`, or
  JavaScript modules).
- {@link backolon!Module | Module} and {@link backolon!Env | Env} -- a loaded
  module and the scope it runs in; the host can read and define bindings
  directly with `mod.get` / `mod.add` / `mod.const`.
- {@link backolon!Builtin | Builtin} and `moduleHelper` -- expose native
  functions and whole host modules to scripts, with signatures describing how
  arguments bind.
- {@link backolon!Context | Context} and {@link backolon!TaskGen | TaskGen} --
  the execution context and the generator type every Backolon call is; yielding
  a promise parks the task until it settles, which is how async host functions
  are awaited from scripts.
- {@link backolon!BaseBackolonError | BaseBackolonError} and the `english`
  message catalog -- errors escaping an evaluation, and the templates that
  render their message keys.

There is also a Bun/esbuild plugin (`@r47onfire/backolon/plugin`) that loads
`.bk` files as precompiled, frozen AST modules, so shipped scripts don't pay the
parse cost at load time.

Importing the package installs the prototype monkeypatches
(`Number.prototype.__add__` and friends) that script values rely on; that is
deliberate, and the embedding guide explains why.

# Embedding Backolon

Backolon runs as a library: the host creates a VM, tells it where module files
come from and where `print`/`input` go, and then evaluates source text, parsed
forms, or script functions. The full TypeScript surface is in the
[JS API reference](/js); this guide is the tour of how the pieces fit together.
The package is `@r47onfire/backolon`; importing it also installs the prototype
monkeypatches (`Number.prototype.__add__` and friends) that script values rely
on.

## The VM

{@link backolon!BackolonVM | BackolonVM} is abstract. A subclass implements two
hooks -- `printhook` for the `print` builtin and `inputhook` for `input` -- and
passes an {@link backolon!Importer | Importer} (below) to the constructor. The
constructor registers the `core:` modules (`core:builtins`, `core:sys`,
`core:grammar`, `core:math`, `core:random`, `core:sort`, `core:oop`,
`core:types`) in the module cache and runs the builtins module body, so a fresh
VM is ready to evaluate code.

### Async handling

Backolon's approach to async handling is a little weird to be able to do what it
does. Normally, in JavaScript, async operations must be `await`ed, in order to
get the value. Any use of `await` also forces its enclosing function
[(and then anything that calls that function in turn recursively all the way up)](https://journal.stuffwithstuff.com/2015/02/01/what-color-is-your-function/#a-colorful-allegory)
to be `async` - but some things don't really need to be async to work. Awaiting
also forces the JavaScript interpreter to task-switch, which has a significant
performance penalty if it's being done thousands of times per frame.

Instead, Backolon replaces `await` with `yield` - all Backolon functions are
{@link backolon!TaskGen | generators}, which yield nothing at all (the result
object is immediately `{ done: true }`). Unless they go async, in that case the
values yielded are the things to be awaited, and the await result gets fed back
into the generator, to be returned by the `yield` expression (you do know that
it's an expression, right?). {@link backolon!Task | Task} takes care of this
automatically.

The consequence is when combined with some ES6 class wackery, Backolon function
objects can genuinely be called by JavaScript as if they were a normal function.
(They will throw an error if they go async in a sync context, though.)

### Modules

Modules come from an {@link backolon!Importer | Importer}, which is three
pieces:

- A {@link backolon!Resolver | Resolver} turns an import specifier URL into
  candidate file URLs, in preference order. The bundled {@link
  backolon!IndexResolver | IndexResolver} yields the path as-is, then with
  `.bk`, `.bk.json`, `.min.js`, and `.js` appended, then as a directory
  containing an `index` file with each of those extensions.
- {@link backolon!Finder | Finder}s fetch a candidate's contents. The importer
  asks each finder to `match(url)`; the first non-`undefined` result serves that
  URL through `stat` (does it exist) and the `get*` methods. The base {@link
  backolon!Finder | Finder} implements `getText` by decoding `getBytes` as
  UTF-8, `getJSON` by parsing `getText`, and `getImport` by `import()`-ing the
  URL directly, so a finder usually only overrides `match`, `stat`, and one
  fetch method.
- {@link backolon!Loader | Loader}s turn fetched contents into a running module,
  chosen by URL: `.bk` is Backolon source (parsed and evaluated statement by
  statement, so a `use()` mid-file affects how the rest of the file parses),
  `.bk.json` is a pre-parsed, frozen module, and `.js` is a JavaScript module
  whose exports must provide `setup(module, query, vm)`, a generator that
  installs bindings on the module. Pass your own loader array as the importer's
  third argument to customize this.

Here is a complete host with an in-memory file system:

```ts
import {
    BackolonVM,
    callValue,
    Finder,
    Importer,
    IndexResolver,
    type Context,
    type TaskGen,
} from "@r47onfire/backolon";

class MemoryFinder extends Finder {
    constructor(private files: Record<string, string>) {
        super();
    }
    match(url: URL) {
        return url.protocol === "app:" ? this : undefined;
    }
    *stat(ctx: Context, url: URL): TaskGen<boolean> {
        return url.href in this.files;
    }
    *getText(ctx: Context, url: URL): TaskGen<string> {
        return this.files[url.href]!;
    }
}

class HostVM extends BackolonVM {
    lines: string[] = [];
    constructor(files: Record<string, string>) {
        super(new Importer(new IndexResolver(), [new MemoryFinder(files)]));
    }
    *printhook(
        ctx: Context,
        items: unknown[],
        stream?: unknown,
    ): TaskGen<void> {
        const parts: string[] = [];
        for (const item of items)
            parts.push(
                typeof item === "string"
                    ? item
                    : yield* callValue(
                          ctx,
                          this.builtins.get("repr"),
                          undefined,
                          [item],
                          true,
                      ),
            );
        this.lines.push(parts.join(" "));
    }
    *inputhook(
        ctx: Context,
        prompt?: unknown,
        stream?: unknown,
    ): TaskGen<string> {
        return "Ada";
    }
}
```

Notes on the hooks:

- `printhook` receives the raw argument values; formatting them is the host's
  job. Strings print as themselves; anything else goes through the `repr`
  builtin, as above. The optional `stream` is whatever the script passed as
  `print(..., to: stream)` -- its meaning is up to the host.
- `inputhook` receives the optional prompt and the `from:` stream argument, and
  returns the line that was read. Yielding a promise parks the task, so an
  interactive host returns the user's eventual answer.
- `vm.platform` describes the host
  (`{host, runtime, version, os, architecture}`), detected from the JavaScript
  environment, and `vm.features` is the trait set scripts test with `in` (the
  implementation, host, runtime, os, and architecture by default). `core:sys`'s
  `platform` and `features` are those exact objects, live: patch the platform's
  fields to describe a host detection cannot see (a console, a wasm sandbox),
  and add your own traits -- a loaded plugin's id, say -- with
  `vm.features.add(...)`, at construction or later; scripts see the change.
  Mutate rather than replace: `core:sys` holds the original objects.
- `vm.argv` is the argument array scripts read as `core:sys`'s `argv` (`argv[0]`
  the program, the rest its arguments), empty unless the host fills it -- the
  `backolon` CLI does, from its own command line. It is the same live array;
  push into it rather than replacing it.

### Sandboxing with createTask

Every task the VM starts -- the builtins load, module loads, threads, and the
ad-hoc tasks behind `eval`/`call`/`evalText` -- is created through the
overridable `createTask(id, priority)` hook. Override it to return a {@link
backolon!Task | Task} subclass whose `eval` inspects every value evaluation
produces, to count evaluations, transform results, or reject values a sandboxed
script must not get hold of:

```ts
import { BackolonVM, Task } from "@r47onfire/backolon";
import { issubclass } from "@r47onfire/game-math";

const banned = [
    Function,
    async function () {}.constructor,
    function* () {}.constructor,
    async function* () {}.constructor,
    Object.getPrototypeOf,
    Reflect.getPrototypeOf,
    Object.setPrototypeOf,
    Reflect.setPrototypeOf,
    Proxy,
];

class SandboxTask extends Task {
    override *eval(form, ctx, wrappers) {
        const value = yield* super.eval(form, ctx, wrappers);
        if (banned.some((val) => value === val || issubclass(value, val)))
            throw new Error("nope");
        return value;
    }
}

class SandboxVM extends BackolonVM {
    override createTask(id: string, priority: number) {
        return new SandboxTask(this, id, priority);
    }
    // printhook/inputhook as above
}
```

One caveat: `createTask` is called from the `BackolonVM` constructor (to load
the builtins module), before a subclass's field initializers have run. An
override must not rely on subclass instance state being initialized yet --
initialize lazily (`this.count ??= 0`, with the field declared `declare` so its
definition does not wipe the recorded value afterwards) or keep the state on the
task itself.

## Running code

The usual entry points, from highest to lowest level:

- `vm.evalText(module, url, text, shouldStop?)` evaluates source text in a
  module's environment, one statement at a time, awaiting host promises as they
  settle, and returns a promise for the last statement's value. Because parsing
  is statement-at-a-time, a `use()` in the text changes how later statements
  parse, exactly as in a module file. The task is cooperative -- it yields to
  the host periodically -- and `shouldStop` is polled between slices; returning
  true interrupts the evaluation with a {@link backolon!KeyboardInterrupt |
  KeyboardInterrupt}. This is what the REPL runs per cell.
- `vm.startThread(url, source?)` starts a task that loads the module at `url` as
  a main module (its `__main__` is true) and returns the {@link backolon!Task |
  Task}; the task's result is the module. If `source` is given it is used as the
  module's text instead of fetching the file. Drive tasks with `vm.runAll()`
  (step every runnable task at the highest priority; returns whether any work
  was done) or `await vm.waitForAll()` (run until nothing is runnable, flushing
  promise handlers between rounds). A {@link backolon!Task | Task} is an event
  dispatcher: `task.on("finish", value => ...)` and
  `task.on("error", error => ...)`, and `task.done`/`task.result` hold the
  outcome.
- `vm.eval(form, env, module?)` and `vm.evalAsync(...)` evaluate an
  already-parsed form; `vm.call(f, thisArg, args, env, module?)` and
  `vm.callAsync(...)` call a script callable with computed arguments. The
  synchronous versions throw if the evaluation yields a promise (it has gone
  async); the `Async` versions await each yielded promise. `env` is the scope to
  run in -- usually a {@link backolon!Module | Module}, which is an {@link
  backolon!Env | Env} -- and without a module the form runs in the module `env`
  belongs to, or a fresh anonymous module (`vm.anonymousModule()`, registered
  nowhere) if it belongs to none.

Modules are created and cached by URL: `vm.createAndCacheModule(url, parent)`
makes an empty module with the builtins in scope, `vm.getModule(url)` looks one
up, and `vm.cacheModule(mod)` registers one you built yourself. `vm.modules` is
the live registry, keyed by URL href (scripts see it as `core:sys.modules`).
From the host, `mod.get(name)` reads a binding directly, `mod.add(name, value)`
defines one, and `mod.const(name, value)` defines a constant. Only names a
script module `export`s are visible to other scripts; the host is not bound by
that.

```ts
const vm = new HostVM({
    "app:///main.bk": "export let answer = 40 + 2",
});
const url = new URL("app:///repl.bk");
const mod = vm.createAndCacheModule(url, null);
const value = await vm.evalText(
    mod,
    url,
    'print "hi", 1 + 2\nlet x = 6 * 7\nx',
);
// value is 42; vm.lines is ["hi 3"]

const task = vm.startThread(new URL("app:///main.bk"));
await vm.waitForAll();
task.result.get("answer"); // 42
```

Parsing is Nebula's job. To evaluate a form yourself, parse with the module's
grammar (so any patches it has `use`d are in effect), condense the CST, and hand
it to `vm.eval`:

```ts
import { parseToCST } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";

const form = condenseCST(
    parseToCST("1 + 2", url, 0, "exprs", mod.grammar, "exprs"),
);
vm.eval(form, mod); // 3
await vm.evalAsync(form, mod); // 3
```

The module loader additionally passes a `"BAD"` error-recovery rule and the
module's parse memo. The memo is keyed by position within one text: never share
it across different texts, or it will serve stale statements (`evalText` resets
it for exactly this reason).

Calling a script function from the host:

```ts
await vm.evalText(mod, url, "let double = fn(x) x * 2");
vm.call(mod.get("double"), undefined, [21], mod); // 42
await vm.callAsync(mod.get("double"), undefined, [21], mod); // 42
```

Errors escaping an evaluation are {@link backolon!BaseBackolonError |
BaseBackolonError} instances (see
[Error handling](/repl/?notebook=/docs/error-handling.json)). `error.message` is
a message key such as `"backolon.variable.nonexistent"`, `error.offense` is the
array of values the message template is filled in from, and `error.traceback` is
the recorded stack. The `english` catalog exported from the package maps keys to
templates if the host wants to render its own messages.

## Host modules

`moduleHelper(vm, name, bindings, docs?, loadBody?, exports?)` creates and
caches a builtin module from native bindings, installed as constants and
exported by default. Native functions are {@link backolon!Builtin | Builtin}
objects: a function taking the {@link backolon!Context | Context} plus the
call's arguments, and a signature describing how arguments bind ({@link
backolon!ONE_ARG_SIG | ONE_ARG_SIG}, {@link backolon!TWO_ARGS_SIG |
TWO_ARGS_SIG}, {@link backolon!NO_ARGS_SIG | NO_ARGS_SIG}, {@link
backolon!ARGUMENTS_SIG | ARGUMENTS_SIG}, and friends, or a {@link
backolon!Signature | Signature} object of your own). The function may return a
value, a promise (awaited), or a generator (driven as a {@link backolon!TaskGen
| TaskGen}, so it can `yield*` other calls). The optional `loadBody` thunk
returns a parsed CST for a Backolon body that runs on first import -- that is
how split TypeScript/Backolon standard library modules work -- and bindings it
defines become constants.

```ts
import { Builtin, moduleHelper, ONE_ARG_SIG } from "@r47onfire/backolon";

moduleHelper(vm, "app:host", {
    greet: new Builtin((ctx, name) => `hello ${name}`, ONE_ARG_SIG),
});
await vm.evalText(mod, url, 'import("app:host").greet("Ada")');
// "hello Ada"
```

## Audit hooks

Operations that reach outside the sandbox raise audit events on the VM. The host
listens with `vm.on(event, handler)` (the VM is an event dispatcher), scripts
register hooks with `vm.addAuditHook(callable)` -- or from inside a program,
`core:sys.add_audit_hook` -- and either side can raise an event with
`vm.emit(name, payload)` (scripts: `core:sys.audit`). A script hook is called
synchronously as `hook(event, payload)` on every event; a hook that throws
prevents the operation that raised the event. Hooks are not re-entered while
they run, and registering a hook fires the `add_audit_hook` event before the new
hook is added, so a hook never sees its own registration.

| Event                   | Payload                | Raised when                                      |
| ----------------------- | ---------------------- | ------------------------------------------------ |
| `add_audit_hook`        | none                   | a script audit hook is registered                |
| `call_js_function`      | `[f, args]`            | a plain JavaScript function is called            |
| `construct_js_function` | `[f, args]`            | a JavaScript function is constructed with `::()` |
| `object_get_prop`       | `[key, object]`        | a property is read from a host object            |
| `object_set_prop`       | `[key, object, value]` | a property is written                            |
| `object_del_prop`       | `[key, object]`        | a property is deleted                            |
| `loop_check`            | iteration count        | a loop iterates                                  |
| `eval`                  | `[source]`             | the `eval` builtin runs                          |

Custom event names are allowed; the event map has an index signature.

```ts
const events: string[] = [];
vm.on("object_get_prop", ([key, obj]) => events.push(String(key)));
vm.on("eval", ([source]) => events.push("eval:" + source));
await vm.evalText(mod, url, 'eval("1 + 1")');
// events is ["eval:1 + 1"]

await vm.evalText(
    mod,
    url,
    "let seen = []\nlet hook = fn(event, payload) seen.push event",
);
vm.addAuditHook(mod.get("hook"));
vm.emit("eval", ["1 + 1"]);
// mod.get("seen") is ["eval"] -- the hook did not see its own
// registration, which fired before it was added
```

## Grammar patches from the host

A module records grammar patches in `mod.patches`, a list of {@link
@r47onfire/nebula!PatchOp | PatchOp}s (Nebula's patch operations over Backolon's
grammar entries). Importing the module only records them; a script applies them
to its own module with `use`, which changes how the rest of that file parses.
From JavaScript, build the ops with Nebula's combinator factories and
`makeFormFunc` for run handlers, push them on a module, and cache it where
scripts can import it:

```ts
import { donate, lookahead, op, rule } from "@r47onfire/nebula";
import { makeFormFunc, Module, type PatchOp } from "@r47onfire/backolon";

// A >< average operator, as a new precedence level above term.
const avgOps: PatchOp[] = [
    {
        op: "addRule",
        name: "avg",
        entry: {
            def: op("operator", "><"),
            run: makeFormFunc(function* (ctx, node) {
                const { 0: leftNode, 1: rightNode } = node.children!;
                const left = yield* ctx.task.eval(leftNode!, ctx, []);
                const right = yield* ctx.task.eval(rightNode!, ctx, []);
                return (left + right) / 2;
            }),
        },
    },
    {
        op: "insertAbove",
        above: "term",
        name: "avg_level",
        entry: {
            def: rule(
                "binary_op",
                rule("term"),
                donate(rule("avg")),
                rule("avg_level"),
                rule("term"),
                lookahead(false, rule("assign_op")),
            ),
        },
    },
];
const avg = new Module([vm.builtins], new URL("app:///avg.bk"), null);
avg.patches.push(...avgOps);
vm.cacheModule(avg);

const url2 = new URL("app:///uses-avg.bk");
const mod2 = vm.createAndCacheModule(url2, null);
await vm.evalText(mod2, url2, 'use import "app:///avg.bk"\n2 >< 4');
// 3
```

Scripts do the same thing from inside the language with `core:grammar`, which
records exactly these patch operations on the calling module; see
[Extending the grammar](/repl/?notebook=/docs/grammar-extension.json).
`mod.includeSyntax(other)` is the host-side equivalent of `use`: it applies
another module's recorded patches to `mod`'s grammar immediately.

## See also

- [Introduction notebook](/repl/?notebook=/docs/introduction.json) -- the
  language tour, runnable in the REPL
- [Differences from other languages](/repl/?notebook=/docs/differences/index.json)
- [Language reference](/docs/)

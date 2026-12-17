# Backolon

Backolon is a simple, homoiconic scripting language designed to be embedded in
JavaScript/TypeScript applications. <!-- It is the scripting language of
[Aelith](https://github.com/r47onfire/aelith), a game built on a custom engine,
but it works anywhere you need user scripts with syntax you can grow. -->

It is designed to be:

- **Extensible:** the grammar is a table of PEG-style combinator data, and
  modules can record grammar patches that other modules apply at runtime -- new
  syntax can take effect in the middle of the file that imports it.
- **Homoiconic:** quote and quasiquote hand you the AST itself as data, so
  macros and code generation need no separate template language.
- **Embeddable:** the interpreter provides hooks and events to monitor what it's
  doing and specialize common surfaces to the environment it's in.

## Quick example

```backolon
## Hello World
print "Hello, World!"

## List filtering, mapping, reducing
[1, 2, 3, 4, 5] |?> it % 2 == 1 |*> it * it |+>[0] _ + it ## -> 35

## Fizzbuzz
let fizzbuzz = fn(n) n % 15 == 0 ? "fizzbuzz" : n % 5 == 0 ? "buzz" : n % 3 == 0 ? "fizz" : "\(n)"
let i = 1
while i <= 15
    print fizzbuzz(i)
    i += 1
end

## Code as data: quasiquote builds a form with values spliced in
let x = 2
let form = { 1 + $x }
print form ## -> (1 + 2)
## quasiquote returns a block, which can be called like a function to evaluate it
form() ## -> 3
```

## Why Backolon?

Most embeddable languages give you a fixed syntax and a foreign-function
interface. Backolon additionally gives you the grammar: because the syntax is
manipulable at runtime, a library can ship new syntax alongside its functions
that make it more ergonomic or intuitive to use, instead of kludging their way
through the stock grammar. It is a good fit for game scripting, configuration
with a little logic in it, and DSLs that need to stay readable.

## Embedding in JavaScript

Subclass `BackolonVM`, implement the two I/O hooks, and start a thread:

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
        // you could also put readline in here
        return "";
    }
}

const vm = new ConsoleVM(new Importer(new IndexResolver(), []));
const task = vm.startThread(new URL("main.bk"), 'print "Hello, World!"');
await vm.waitForAll();
```

There is also a Bun/esbuild plugin (`@r47onfire/backolon/plugin`) that loads
`.bk` files as precompiled, frozen AST modules, so shipped scripts don't pay the
parse cost at load time.

## Building from source

Backolon depends on [Nebula][nebula], which is a git submodule, so clone
recursively (or run `git submodule update --init` in an existing clone) before
installing:

```sh
git clone --recurse-submodules https://github.com/r47onfire/backolon.git
cd backolon
bun install
bun test
```

## Learn more

- [Browser REPL][repl] - run Backolon interactively
- [Language docs][langdocs] - syntax and runtime reference
- [Embedding docs][jsdoc] - JavaScript API and examples

## Why is it called "Backolon"?

Good question. [@imaginarny](https://github.com/imaginarny) suggested the name
when I showed him an early draft of the syntax back when this was just "the
scripting language I'm making for
[Aelith](https://github.com/r47onfire/aelith)[^1]. Perhaps it was the quote
operator `` ` `` used to escape a symbol so it can be used as a key in a map
combined with the syntax for maps, `[:]` for an empty one.

## Okay, how does it work?

### Parsing

There is no tokenizer. Backolon's grammar is written with [Nebula][nebula], a
left-recursive Packrat parser combinator library. Every rule is a chunk of
grammar plus an optional handler that evaluates nodes of that rule. Parsing
produces a concrete syntax tree, which is then condensed into the form the
evaluator walks.

Because the grammar is data, it can be patched. A module records patch
operations -- add a rule, add or replace an alternative, insert a rule above
another -- and `use()` applies another module's patches to the current module's
grammar. Modules are loaded one statement at a time, re-reading the grammar for
each statement, so a `use()` on line 3 changes how line 4 parses. Each module
carries its own grammar, so extensions stay scoped to the modules that asked for
them.

### Lambdas

`fn` creates a lambda: `fn(name, punct = "!") "hello, \(name)\(punct)"`.
Parameters can be ordinary (evaluated eagerly), macro parameters (`` ` ``; the
variable is given the AST node directly without evaluating it), block parameters
(`^`; the argument gets an object that when called, evaluates the expression
passed to the argument in the environment it was written in), or reference
parameters (`&`; the parameter gets a pointer to the assignable location
described by the argument expression). Rest and keyword-rest splats,
per-parameter option lists, and defaults are also supported.

Outside of a parameter list, quote (`` ` ``) turns a form into data: a name
quotes to its text, a literal to its value, and anything compound to a block. A
`{...}` template is a quasiquote: `$name` splices a value in, so code can be
assembled from pieces and handed to anything that evaluates forms.

### Runtime

The evaluator is a tree-walking interpreter. Every thread of execution is a
`Task` driven by the host, so a host can run many scripts cooperatively and
decide exactly when each one gets stepped. Objects are duck-typed -- behavior
comes from Python-style dunder methods (`__call__`, `__new__`,
`__getattribute__`, `__add__`, and friends), which JavaScript values also
implement through prototype monkeypatching, so host values and script values
interoperate through the same operators.

Inside a function body, a special `return` function is injected into its
scope -- `break`, `continue`, and a try-handler's `resume` work the same way --
they are ordinary values, passed around and called like anything else. (They are
not full first-class continuations; storing a function call's `return` somewhere
and then calling it after the function has already returned will not magically
jump back into that invocation as a continuation would; it simply causes the
Backolon interpreter to die a very horrible death.)

The VM emits audit events (property reads and writes, JavaScript calls, loop
iterations), and scripts or hosts can register hooks with `sys.add_audit_hook`
to observe -- or police -- what a script does, such as stopping an infinite
loop. The `core:sys` module also exposes the module registry (`sys.modules`) and
host information (`sys.platform`, `sys.implementation`, `sys.features`).

[repl]: https://backolon.js.org/repl/
[langdocs]: https://backolon.js.org/docs/
[jsdoc]: https://backolon.js.org/api/backolon/
[nebula]: https://r47onfire.github.io/nebula

[^1]:
    [@imaginarny](https://github.com/imaginarny) also created the logo, thanks!

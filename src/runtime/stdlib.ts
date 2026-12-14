import { CSTNode, parseToCST } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { readFileSync } from "node:fs";
import type { Documented } from "../doc";
import {
    AttributeError,
    BackolonError,
    BaseBackolonError,
    BSyntaxError,
    BTypeError,
    CircularImportError,
    DivideByZeroError,
    EOFError,
    ImportError,
    IndexError,
    KeyboardInterrupt,
    KeyError,
    MathError,
    ModuleNotFoundError,
    NameError,
    NotImplementedError,
    OverflowError,
    RecursionError,
    RuntimeError,
    ValueError,
} from "../errors/classes";
import { Builtin, ONE_ARG_SIG, Signature } from "../obj/builtin_function";
import { Ellipsis, NotImplemented } from "../obj/no_truth_value";
import { bool, type Callable } from "../obj/protocol";
import { Ref } from "../obj/ref";
import { callValue } from "./call";
import { MacroWrapper, RefWrapper } from "../obj/wrapper";
import { Identifier, objectEntries, Writable } from "../utils";
import { Block } from "./block";
import { backolonGrammar } from "./builtins";
import { GeneratorLambda, YieldAllFrom, Yielded } from "./generator";
import { getIterator, nextItem } from "./iterate";
import { Lambda } from "./lambda";
import { currentModule, LazyBuiltinModule, Module } from "./modules/module";
import stdlibAst from "./stdlib.bk";
import { handleError } from "./trycatch";
import { getVersion } from "./version.macro" with { type: "macro" };
import type { BackolonVM, TaskGen } from "./vm";

/**
 * Create and cache a builtin module from native `bindings` (installed as
 * constants, with `docs`), optionally with a Backolon body supplied as a thunk
 * returning its parsed CST -- the shape the .bk plugin's lazy exports take. The
 * body is run on first import.
 */
export const moduleHelper = <T extends Identifier>(
    vm: BackolonVM,
    modName: string,
    bindings: Record<T, any>,
    docs: Partial<Record<T, string>> = {},
    loadBody?: () => CSTNode<any>,
) => {
    const mod = vm.cacheModule(
        new LazyBuiltinModule(
            vm.builtins ? [vm.builtins] : [],
            new URL(modName),
            null,
            loadBody,
        ),
    );
    for (const [key, value] of objectEntries(bindings)) mod.const(key, value);
    for (const [key, doc] of objectEntries(docs as Record<T, string>)) {
        if (doc === undefined) continue;
        mod.docs.set(key, doc);
        // Try to set member.__doc__ if possible
        const value = bindings[key];
        if (
            (typeof value === "object" || typeof value === "function") &&
            value !== null &&
            Reflect.isExtensible(value) &&
            !Object.hasOwnProperty.call(value, "__doc__")
        )
            (value as Writable<Documented>).__doc__ = doc;
    }
    return mod;
};

/**
 * `import(spec)`: load the module at `spec` and return it. A string specifier
 * is resolved against the current module's URL first (the URL is constructed
 * here, not by the caller); a URL object is used as-is. Importing only loads
 * and returns the module -- in particular it never applies the module's grammar
 * patches (that is `use`).
 */
export const importBuiltin = new Builtin(
    function* (ctx, spec) {
        const parent = currentModule(ctx) ?? null;
        let url: URL;
        if (spec instanceof URL) url = spec;
        else if (typeof spec === "string") url = new URL(spec, parent?.id);
        else
            return yield* handleError(
                ctx,
                new BTypeError("backolon.import.specifier_type", [spec]),
            );
        return yield* ctx.task.vm.importer.loadModule(ctx, parent, url, false);
    },
    ONE_ARG_SIG,
    `Load a module and return it, without applying its grammar patches.
If the specifier is a string, it is resolved against the current module's URL, so relative specifiers work the way they do on the web.
Modules are cached, so importing the same module twice returns the same module object, and its body only runs once.
Importing never changes the importing module's grammar -- that is [[use]]'s job.
.func import(spec)
..param {string | [[URL]]} spec - where to load the module from. a string is resolved against the current module's URL, a URL object is used as-is
..returns {Module} the loaded module
..throws [[TypeError]] - the specifier is neither a string nor a URL
..throws [[ModuleNotFoundError]] - no module exists at the resolved URL
..throws [[CircularImportError]] - the module imports itself, directly or through a chain of imports, before it has finished loading`,
);

/**
 * `use(module)`: apply a module's recorded grammar patches to the current
 * scope. Returns the module, so `use(import("..."))` chains.
 */
export const useBuiltin = new Builtin(
    function* (ctx, mod) {
        if (currentModule(ctx)?.frozen)
            return yield* handleError(
                ctx,
                new RuntimeError("backolon.import.frozen", []),
            );
        if (!(mod instanceof Module))
            return yield* handleError(
                ctx,
                new BTypeError("backolon.import.use_type", [mod]),
            );
        currentModule(ctx)!.includeSyntax(mod);
        return mod;
    },
    ONE_ARG_SIG,
    `Apply a module's recorded grammar patches to the current module.
From the next statement onward, the current module parses with the patched grammar, so a [[use]] near the top of a file changes how the rest of the file reads. The patches are scoped to this module and do not affect the parse state of other modules.
.func use(module)
..param {Module} module - the module whose grammar patches to apply, usually the result of [[import]]
..returns {Module} the same module that was passed in
..throws [[TypeError]] - if the argument is not a module
..throws [[RuntimeError]] - if the current module is frozen (precompiled)`,
);

/**
 * `print(...)`: the default print, which just calls
 * {@link BackolonVM.printhook}.
 */
export const printBuiltin = new Builtin(
    function* (ctx, args, rest) {
        return yield* ctx.task.vm.printhook(ctx, args, rest.to);
    },
    {
        head: [] as const,
        tail: [] as const,
        posRest: "data",
        kwRest: "options",
        byName: { data: { kind: "normal" }, options: { kind: "normal" } },
    } satisfies Signature,
    `Print values through the host's print hook.
.func print(...data, to: stream)
..param ...data - the values to print
..param {any} [to=undefined] - a keyword argument naming where to print, passed through to the host's print hook; what it means (a stream, a file, etc) is up to the host.
..returns {any} whatever the host's print hook returns, normally nothing.`,
);

/**
 * `input(...)`: the default input, which just calls
 * {@link BackolonVM.inputhook}.
 */
export const inputBuiltin = new Builtin(
    function* (ctx, prompt, from) {
        return yield* ctx.task.vm.inputhook(ctx, prompt, from);
    },
    {
        head: ["prompt", "from"] as const,
        tail: [] as const,
        byName: {
            prompt: { kind: "normal", opt: true },
            from: { kind: "normal", opt: true },
        },
    } satisfies Signature,
    `Read a line of input through the host's input hook.
.func input(prompt, from)
..param {string} [prompt=undefined] - a prompt to show, passed through to the host's input hook
..param {any} [from=undefined] - where to read from, passed through to the host's input hook; what it means is up to the host
..returns {string} the line that was read`,
);

/** `bool(x)`: the truthiness protocol {@link bool} */
export const boolBuiltin = new Builtin(
    function* (ctx, value) {
        return yield* bool(ctx, value);
    },
    ONE_ARG_SIG,
    `Returns the truthiness of a value.
''false'', ''null'', ''undefined'', zero, and empty containers are falsy; everything else is truthy. A value can decide for itself with a ''__bool__'' method; if that returns [[NotImplemented]], emptiness decides instead.
.func bool(x)
..param {any} x - the value to test
..returns {boolean} whether the value is truthy`,
);

/** `sys.add_audit_hook(hook)`: see {@link BackolonVM.addAuditHook}. */
export const addAuditHookBuiltin = new Builtin(
    (ctx, hook) => {
        ctx.task.vm.addAuditHook(hook as Callable<any, any>);
    },
    ONE_ARG_SIG,
    `Register a function as an audit hook.
The hook is called synchronously, as ''hook(event, payload)'', on every audit event: operations that reach outside the sandbox, such as reading or writing a host object's properties (''object_get_prop'', ''object_set_prop'', ''object_del_prop''), calling or constructing JavaScript functions (''call_js_function'', ''construct_js_function''), and loop iterations (''loop_check''; payload is the iteration count).
Registering a hook is itself audited (the ''add_audit_hook'' event).
Hooks are not re-entered while they run.
.func add_audit_hook(hook)
..param {function} hook - called with the event name and payload on every audit event
...throws any - throw an error to cancel the operation
..returns {undefined}`,
);

/** `sys.audit(event, args)`: see {@link BackolonVM.emit}. */
export const raiseAuditEventBuiltin = new Builtin(
    (ctx, event: any, args: any[]) => {
        ctx.task.vm.emit(event, ...args);
    },
    {
        head: ["event"] as const,
        tail: [] as const,
        posRest: "args",
        byName: {
            event: { kind: "normal" },
            args: { kind: "normal" },
        },
    },
    `Raise an audit event, as if the operation it names were happening.
Every registered audit hook is called with the event name and payload.
See [[add_audit_hook]].
.func audit(event, ...args)
..param {string} event - the event name
..param ...args - the event payload items, passed to the hooks
..returns {undefined}`,
);

/**
 * `gen(fn)`: turn a function into a generator function. Calling the result does
 * not run the body; it returns a generator iterator whose `__next__(send?)`
 * runs the body to its next [[yield]], returning the yielded value, or Ellipsis
 * once the body finishes. The generator function itself is iterable (its
 * `__iter__` calls it with no arguments), and so is the generator it returns.
 */
export const genBuiltin = new Builtin(
    function* (ctx, fn) {
        if (!(fn instanceof Lambda))
            return yield* handleError(
                ctx,
                new BTypeError("backolon.generator.not_a_function", [fn]),
            );
        if (fn instanceof GeneratorLambda) return fn;
        return GeneratorLambda.fromLambda(fn);
    },
    ONE_ARG_SIG,
    `Turn a function into a generator function.
Calling the result does not run the body; it returns a generator whose ''__next__(send?)'' runs the body to its next [[yield]] and returns the yielded value, or [[Ellipsis]] once the body finishes (the body's return value is discarded). The argument of ''__next__'' becomes the value of the [[yield]] form it resumes. A [[for]] loop drives a generator for you, and the generator function itself is iterable when it takes no arguments.
.func gen(fn)
..param {function} fn - the function whose body becomes the generator body; it may use [[yield]]
..returns {function} the generator function, with the same parameters, closure, and docstring
..throws [[TypeError]] - the argument is not a function defined with ''fn''`,
);

export const yieldBuiltin = new Builtin(
    function* (ctx, value): TaskGen<any> {
        if (value instanceof YieldAllFrom) {
            // oh my god a 3rd place where the iterator loop is duplicated
            const iterator = yield* getIterator(ctx, value.value);
            let send: any = undefined;
            let result: any = null;
            for (;;) {
                const item = yield* nextItem(ctx, iterator, send);
                if (item === Ellipsis) return result;
                send = yield new Yielded(item);
                result = send ?? null;
                // a plain iterator's __next__ takes no argument, and
                // an unsent resume arrives as null
                if (send === null) send = undefined;
            }
        } else return yield new Yielded(value);
    },
    {
        byName: { value: { kind: "normal", opt: true } },
        head: ["value"],
        tail: [],
    } as Signature<["value"], never, [], never>,
    `Yields a value from a generator.
Only meaningful inside a function wrapped in [[gen]].
Yielding outside a generator is an error.
.func yield(value)
..param {any} [value=undefined] - The value to yield - can be a special value from [[from]] if multiple values need to be yielded at once
..returns {any} - whatever was sent back in to the generator via the ''__next__'' method
..throws [[RuntimeError]] - if called from outside of a generator`,
);

export const fromBuiltin = new Builtin(
    function* (_ctx, value): TaskGen<any> {
        return new YieldAllFrom(value);
    },
    {
        byName: { value: { kind: "normal" } },
        head: ["value"],
        tail: [],
    } as Signature<["value"], never, [], never>,
    `Returns a special value that tells [[yield]] to yield the items inside the given iterable.
Only meaningful if passed directly or indirectly to [[yield]].
Yielding outside a generator is an error.
.func yield(value)
..param {iterable} value- The values to yield
..returns {<internal value>} - form to pass to [[yield]]`,
);

export const throwBuiltin = new Builtin(
    function* (ctx, error): TaskGen<any> {
        if (!(error instanceof BaseBackolonError))
            return yield* handleError(
                ctx,
                new BTypeError("backolon.throw.not_an_error", [error]),
            );
        return yield* handleError(ctx, error);
    },
    ONE_ARG_SIG,
    `Raise an error, as if it had just occurred here.
The error goes through the usual handler machinery, so an enclosing try can catch it -- and resume it, in which case the resume value is the value of the throw call.
Construct errors with the error classes, e.g. ''throw ValueError::()'' or with a message key and offense, ''throw KeyError::("backolon.eval.no_key", [map, key])''.
.func throw(error)
..param {BaseBackolonError} error - the error instance to raise
..returns {any} the resume value, if a handler resumes the throw
..throws [[TypeError]] - the argument is not a [[BaseBackolonError]] instance`,
);

/**
 * `macro(form)`: wrap a form so that wherever the result lands -- typically the
 * caller of the function returning it -- it is evaluated there, in that code's
 * environment, instead of here. The form may be a template (`{...}`, whose
 * unquotes already ran here), a quoted form (`` `... ``, which quotes a name to
 * its text and anything else to a block), or a macro parameter's form forwarded
 * as-is.
 */
export const macroBuiltin = new Builtin(
    function* (ctx, form): TaskGen<any> {
        if (form instanceof CSTNode) return new MacroWrapper(form, ctx);
        if (form instanceof Block) {
            const forms = form.forms;
            if (forms.length === 1) return new MacroWrapper(forms[0]!, ctx);
            // A template of several statements expands to all of them, in
            // order, as one sequence form.
            return new MacroWrapper(
                new CSTNode(forms[0]!.span, "exprs", forms),
                ctx,
            );
        }
        if (typeof form === "string") {
            // A quoted name is its own text; expand it back into a name
            // form so it resolves where the result lands. Attribute it to
            // the argument expression, like usual.
            const argForm = ctx.argForms?.get("form");
            const quoted = argForm?.children?.[0];
            const top = ctx.traceback?.value;
            const span =
                argForm?.type === "quote" && quoted?.type === "name"
                    ? quoted.span
                    : (argForm?.span ??
                          ctx.callSite ??
                          (top?.leaf ? top.location : undefined))!;
            const leaf = new CSTNode(span, null, [], false, null, form);
            return new MacroWrapper(new CSTNode(span, "name", [leaf]), ctx);
        }
        return yield* handleError(
            ctx,
            new BTypeError("backolon.macro.not_a_form", [form]),
        );
    },
    {
        head: ["form"],
        tail: [],
        byName: { form: { kind: "normal" } },
    } as Signature<["form"], never, [], never>,
    `Wrap a form to be evaluated where the result lands, not here.
Returning ''macro(form)'' from a function makes the call evaluate form in the caller's environment, like a macro expansion: names in form resolve at the call site, not in the function. The form can be a template ''{...}'' (its unquotes run here, embedding values), a quoted form, or a macro parameter forwarded as-is.
.func macro(form)
..param {block | string | CSTNode} form - the form to expand at the receiving site; a string is a quoted name
..returns {any} whatever form evaluates to where it lands
..throws [[TypeError]] - the argument is not a form`,
);

/**
 * `del(target)`: delete the location target denotes -- a variable binding, a
 * member, or an item -- through its reference's `__del__`. The parameter
 * whitelists the reference wrapper (the `&param` kind), so `del(x)` deletes x's
 * binding rather than reading it; a reference value passed directly (`del(&x)`,
 * `del(r)`) deletes through that reference.
 */
export const delBuiltin = new Builtin(
    function* (ctx, target): TaskGen<any> {
        if (!(target instanceof Ref))
            return yield* handleError(
                ctx,
                new BTypeError("backolon.del.not_a_reference", [target]),
            );
        return yield* callValue(ctx, (target as Ref).__del__, target, [], true);
    },
    {
        head: ["target"],
        tail: [],
        byName: { target: { kind: "normal", wrappers: [RefWrapper] } },
    } as Signature<["target"], never, [], never>,
    `Delete a variable binding, member, or item.
''del x'' deletes x's binding, ''del o.a'' deletes o's a member, and ''del o.("k")'' deletes o's k item; a reference value works too, as in ''del(\\*x)'' (note the parenthesis are required on that one, as ''\\*'' is a binary operator as well). Deleting a constant binding is an error.
.func del(target)
..param {reference} target - the location to delete
..returns {any} - whatever the ''__del__'' method returns (usually ''undefined'')
..throws [[TypeError]] - the argument does not denote a reference`,
);

// Provided by build script
declare global {
    const BUNDLE: boolean | undefined;
}
/**
 * The parsed stdlib.bk. Bundled, the .bk plugin already turned it into a frozen
 * CST; unbundled, parse the file text here, at most once per process (parsing
 * per VM wastes a LOT of time, especially in tests that create a new VM per
 * test)
 */
let cachedStdlibCST: CSTNode<any> | undefined;
const stdlibCST: () => CSTNode<any> =
    typeof BUNDLE !== "undefined" && BUNDLE
        ? // bundled, the plugin's lazy ast function is already the thunk
          (stdlibAst as () => CSTNode<any>)
        : () =>
              (cachedStdlibCST ??= condenseCST(
                  parseToCST(
                      // unbundled, the .bk import is the file's path
                      readFileSync(stdlibAst as unknown as string, "utf8"),
                      new URL("core:builtins/stdlib.bk"),
                      0,
                      "exprs",
                      backolonGrammar,
                      "exprs",
                  ),
              ));

export const createBuiltinsModule = (vm: BackolonVM) => {
    const builtins = moduleHelper(
        vm,
        "core:builtins",
        {
            import: importBuiltin,
            use: useBuiltin,
            print: printBuiltin,
            input: inputBuiltin,
            bool: boolBuiltin,
            gen: genBuiltin,
            yield: yieldBuiltin,
            from: fromBuiltin,
            throw: throwBuiltin,
            macro: macroBuiltin,
            del: delBuiltin,
            NotImplemented,
            Ellipsis,
            URL,
            RuntimeError,
            RecursionError,
            KeyboardInterrupt,
            BackolonError,
            BaseBackolonError,
            TypeError: BTypeError,
            ValueError,
            NameError,
            KeyError,
            IndexError,
            AttributeError,
            EOFError,
            SyntaxError: BSyntaxError,
            NotImplementedError,
            ImportError,
            ModuleNotFoundError,
            CircularImportError,
            MathError,
            OverflowError,
            DivideByZeroError,
        },
        {
            NotImplemented: `The singleton a protocol method returns to decline an operation.
When a dunder method returns ''NotImplemented'', the operation falls back to the other operand's reflected method, and fails if neither side handles it.
.value
.throws [[TypeError]] - when testing for truthiness`,
            Ellipsis: `The exhaustion sentinel.
An iterator's ''__next__'' returns Ellipsis when there are no more items.
Based on Bob Nystrom's ["Well Done" sentinel idea](https://journal.stuffwithstuff.com/2013/04/17/well-done/).
You can [[yield]] it manually to stop iteration early.
.value
.throws [[TypeError]] - when testing for truthiness`,
            URL: `The global Javascript [''URL''](https://developer.mozilla.org/en-US/docs/Web/API/URL/URL) object.
Construct one with ''URL::("...")'', or ''URL::("relative", base)''.
.class
..param {string | URL} url - the URL to parse, absolute unless a base is given
..param {string | URL} [base=undefined] - what a relative url is resolved against`,
            BaseBackolonError: `The base class of any error a Backolon program can throw or catch.
.class
..prop {string} message - the error's message key, such as ''backolon.eval.no_attribute''
..prop {string} name - the error class's name
..prop {any[]} offense - the values that caused the error, which the message template is filled in from`,
            BackolonError: `The base class for ordinary errors.
Catching this catches every normal Backolon error, but not [[RuntimeError]] or [[KeyboardInterrupt]], which derive directly from [[BaseBackolonError]].
.class
..extends BaseBackolonError`,
            RuntimeError: `Something very unexpected went wrong.
Usually a bug in the implementation, or a foreign JavaScript error that escaped into Backolon code.
.class
..extends BaseBackolonError`,
            RecursionError: `The Javascript call stack ran out, usually from unbounded recursion.
.class
..extends RuntimeError`,
            KeyboardInterrupt: `The user pressed the stop button.
Raised by the host to interrupt a running task. It is not a subclass of [[BackolonError]], so ordinary error handling can safely use [[BackolonError]] as a catch-all without catching this.
.class
..extends BaseBackolonError`,
            TypeError: `A value of the wrong type for the operation, such as calling a number or passing a non-string import specifier.
.class
..extends BackolonError`,
            ValueError: `A value of the right type, but invalid in some other way, such as repeating a sequence a non-integer number of times.
.class
..extends BackolonError`,
            NameError: `A name that is not bound in any enclosing scope.
.class
..extends BackolonError`,
            KeyError: `A mapping has no such key.
.class
..extends BackolonError`,
            IndexError: `A list or string index is out of range.
.class
..extends BackolonError`,
            AttributeError: `An object has no such attribute.
.class
..extends BackolonError`,
            EOFError: `Input ended where more was expected.
.class
..extends BackolonError`,
            SyntaxError: `Syntax that could not be parsed, or a form used where the grammar does not allow it.
Raised when execution reaches the offending form, not when the file is loaded, so a syntax error in dead code won't fire.
.class
..extends BackolonError`,
            NotImplementedError: `A function or method that is not implemented, and there is no fallback. Typically used for "todo" stubs and abstract methods.
Not to be confused with the [[NotImplemented]] singleton, which protocol methods return to decline an operation.
.class
..extends BackolonError`,
            ImportError: `The base class for errors that occur while importing a module.
.class
..extends BackolonError`,
            ModuleNotFoundError: `No module exists at the URL [[import]] resolved.
.class
..extends ImportError`,
            CircularImportError: `A module tried to import itself, directly or through a chain of imports, before it finished loading.
.class
..extends ImportError`,
            MathError: `An error in a mathematical operation.
.class
..extends ValueError`,
            OverflowError: `Result too large to represent.
.class
..extends MathError`,
            DivideByZeroError: `An operation that would produce an indeterminate form, such as division by zero, or inverting a singular matrix.
.class
..extends MathError`,
        },
        stdlibCST,
    );
    // Builtins is the root of everything
    (builtins.parents as any) = [];
    return builtins;
};

/** The version of this Backolon implementation. */
const VERSION = getVersion();

const byteorder =
    new Uint8Array(new Uint16Array([0x0102]).buffer)[0] === 0x02
        ? "little"
        : "big";
export const createSysModule = (vm: BackolonVM) => {
    const host = vm.hostInfo();
    const features = new Set(
        ["backolon", host.runtime, host.platform, host.arch].filter(
            (name) => name !== "unknown",
        ),
    );
    return moduleHelper(
        vm,
        "core:sys",
        {
            modules: vm.modules,
            add_audit_hook: addAuditHookBuiltin,
            audit: raiseAuditEventBuiltin,
            implementation: Object.freeze({
                name: "backolon",
                version: VERSION,
            }),
            platform: host.platform,
            byteorder,
            features,
        },
        {
            modules: `The live registry of loaded modules, keyed by module URL.
Importing a module adds it here; the builtins module and this module are already in it.
.value {Record<string, Module>}`,
            implementation: `What is running this code.
.value {object}
..prop {string} name - the implementation's name, "backolon"
..prop {string} version - the implementation's version`,
            platform: `The host platform, as the host reports it: for example "linux", "darwin", or "win32".
"unknown" when the host does not say, as in a browser.
.value {string}`,
            byteorder: `The host's byte order: "little" or "big".
.value {string}`,
            features: `A set of trait names describing this implementation and its host: the implementation, runtime, platform, and architecture, omitting whatever the host does not report.
Test for a trait with ''in'' or ''has'', as in ''sys.features has "linux"''.
.value {[[Set#core:builtins.__grammar__.rich_collection]]<string>}`,
        },
    );
};

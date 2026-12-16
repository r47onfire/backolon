import { CSTNode, parseToCST } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { isArray } from "lib0/array";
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
} from "../../../errors/classes";
import {
    ARGUMENTS_SIG,
    Builtin,
    NativelyCallable,
    ONE_ARG_OPT_SIG,
    ONE_ARG_SIG,
    Signature,
    TWO_ARGS_SIG,
} from "../../../obj/builtin_function";
import { Bytes } from "../../../obj/bytes";
import { Ellipsis, NotImplemented } from "../../../obj/no_truth_value";
import { bool } from "../../../obj/protocol";
import { AttrRef, NameRef, Ref } from "../../../obj/ref";
import { reprOf } from "../../../obj/repr";
import { LetWrapper, MacroWrapper, RefWrapper } from "../../../obj/wrapper";
import { instanceofBypassingSymbolHasInstance } from "../../../utils";
import { Block } from "../../block";
import { backolonGrammar } from "../../builtins";
import { callValue } from "../../call";
import {
    classAttrNames,
    ClassMethod,
    classOf,
    instanceVars,
    isBackolonClass,
    isClassValue,
    isInstanceOf,
    isSubclassOf,
    lookupClassAttr,
    Property,
    SuperProxy,
} from "../../class";
import { Env } from "../../env";
import { GeneratorLambda, YieldAllFrom, Yielded } from "../../generator";
import { getIterator, nextItem } from "../../iterate";
import { Lambda } from "../../lambda";
import { currentModule, Module } from "../../modules/module";
import { handleError } from "../../trycatch";
import type { BackolonVM, TaskGen } from "../../vm";
import { bkBody, moduleHelper } from "../moduleHelper";
// @ts-expect-error
import builtinsAst from "./builtins.bk";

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
 * as-is. Internal, so the expansion is attributed to the enclosing function
 * rather than to `macro` itself.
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
).internal();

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

/**
 * `export(target)`: add names to the current module's export list. The
 * parameter whitelists the reference wrapper like `del`, so `export x` exports
 * x's binding, and the let wrapper, so `export let x = 1` exports everything
 * the let declared; a destructuring-pattern-shaped map (`export [`a:, `b:]`,
 * whose keys are the names), a list or map of references (`export [&a, `b]`),
 * or a single quoted name also work. Only exported names are accessible from
 * outside the module; a script module that never calls export exports nothing.
 */
export const exportBuiltin = new Builtin(
    function* (ctx, target): TaskGen<any> {
        const mod = currentModule(ctx);
        const names: string[] = [];
        const invalid = (obj: any) =>
            handleError(ctx, new BTypeError("backolon.export.invalid", [obj]));
        const collect = function* (item: any): TaskGen<boolean> {
            // Hack to bypass Ref's duck-typing override
            if (instanceofBypassingSymbolHasInstance(item, NameRef)) {
                if (mod && item.env.find(item.name) !== mod)
                    return yield* handleError(
                        ctx,
                        new BTypeError("backolon.export.not_module_level", [
                            item.name,
                        ]),
                    );
                names.push(item.name);
            } else if (
                item instanceof AttrRef &&
                (item as AttrRef).container === mod
            ) {
                names.push(String((item as AttrRef).key));
            } else if (item instanceof LetWrapper) {
                // export let ...: everything the let declared.
                for (const ref of item.refs)
                    if (!(yield* collect(ref))) return false;
            } else if (item instanceof RefWrapper) {
                if (!(yield* collect(item.ref))) return false;
            } else if (typeof item === "string") {
                names.push(item);
            } else if (isArray(item)) {
                for (const sub of item)
                    if (!(yield* collect(sub))) return false;
            } else if (
                item !== null &&
                typeof item === "object" &&
                Reflect.getPrototypeOf(item) === Object.prototype
            ) {
                const values = Object.values(item);
                if (
                    values.length > 0 &&
                    values.every(
                        (v) =>
                            v instanceof Ref ||
                            v instanceof RefWrapper ||
                            v instanceof LetWrapper,
                    )
                ) {
                    // A map of references: export what they denote.
                    for (const sub of values)
                        if (!(yield* collect(sub))) return false;
                } else {
                    // A [`a:, `b:] pattern evaluates to a map keyed by name.
                    names.push(...Object.keys(item));
                }
            } else {
                yield* invalid(item);
                return false;
            }
            return true;
        };
        if (!mod) return yield* invalid(target);
        if (!(yield* collect(target))) return undefined;
        mod.export(names);
        return names;
    },
    {
        head: ["target"],
        tail: [],
        byName: {
            target: { kind: "normal", wrappers: [RefWrapper, LetWrapper] },
        },
    } as Signature<["target"], never, [], never>,
    `Declare names exported from the current module.
''export x'' exports x, and ''export let x = 1'' declares and exports x in one go (everything the let declares, destructuring included).
A pattern exports several at once: ''export [\`a:, \`b:]'' (a list of references or quoted names, ''export [&a, \`b]'', also works).
Only exported names are accessible from outside the module -- a script module that never calls export exports nothing.
Code inside the module is unaffected and can access any variable normally even if it isn't exported.
.func export(target)
..param {reference | map | list | string} target - the variable, pattern, or names to export
..returns {list} the names just exported
..throws [[TypeError]] - the argument is not a variable, pattern, or list of names, or the variable is not declared at module level`,
);

/** Names visible in an environment chain, innermost first. */
const envNames = (env: Env): Set<string | symbol> => {
    const names = new Set<string | symbol>();
    const walk = (e: Env) => {
        for (const key of e.bindings.keys()) names.add(key);
        for (const parent of e.parents) walk(parent);
    };
    walk(env);
    return names;
};

/** Attribute names of a value, for hasattr(). */
const attributeNames = (ctx: any, obj: any): (string | symbol)[] => {
    const names = new Set<string | symbol>();
    if (obj instanceof Module) {
        const own = currentModule(ctx) === obj;
        for (const key of obj.bindings.keys())
            if (own || obj.isExported(key)) names.add(key);
        return [...names].sort();
    }
    if (obj instanceof Env) return [...envNames(obj)].sort();
    if (isBackolonClass(obj)) {
        for (const key of classAttrNames(obj)) names.add(key);
        for (const key of ["__name__", "__doc__", "__bases__", "__mro__"])
            names.add(key);
        return [...names].sort();
    }
    const cls = classOf(obj);
    if (cls) {
        for (const key of instanceVars(obj)!.keys()) names.add(key);
        for (const key of classAttrNames(cls)) names.add(key);
        names.add("__class__");
    }
    let proto: any = obj;
    while (proto !== null && proto !== undefined) {
        for (const key of Reflect.ownKeys(Object(proto))) names.add(key);
        proto = Reflect.getPrototypeOf(Object(proto));
        if (proto === Object.prototype) break;
    }
    return [...names].sort();
};

export const callableBuiltin = new Builtin(
    function* (_ctx, obj) {
        if (obj instanceof NativelyCallable) return true;
        if (typeof obj === "function") return true;
        return (
            obj !== null &&
            typeof obj === "object" &&
            "__call__" in obj &&
            obj.__call__ !== undefined
        );
    },
    ONE_ARG_SIG,
    `Whether a value can be called: a function, a builtin, or an object with a ''__call__'' method.
A class is a constructor function, so it counts as callable, though calling it without ''::()'' is an error.
.func callable(obj)
..param {any} obj - the value to test
..returns {boolean} whether obj can be called`,
);

export const dirBuiltin = new Builtin(
    function* (ctx, obj) {
        if (obj == null) return [...envNames(ctx.env)].sort();
        return Reflect.ownKeys(Object(obj));
    },
    ONE_ARG_OPT_SIG,
    `The own property keys of a value.
Inherited attributes are not included; for a class instance that means its own attributes, not its methods.
With no argument, the names visible in the current scope, sorted.
.func dir(obj)
..param {any} [obj=undefined] - the value to inspect
..returns {list} the own keys, or the scope's names sorted`,
);

export const globalsBuiltin = new Builtin(
    function* (ctx) {
        return currentModule(ctx) ?? ctx.env;
    },
    { head: [], tail: [], byName: {} } as Signature<[], never, [], never>,
    `The current module's environment.
Mutable, so setting keys on it is the same as assigning variables.
.func globals()
..returns {Env} the module environment`,
);

export const localsBuiltin = new Builtin(
    function* (ctx) {
        return ctx.env;
    },
    { head: [], tail: [], byName: {} } as Signature<[], never, [], never>,
    `The current scope's environment.
Mutable, so setting keys on it is the same as assigning variables.
.func locals()
..returns {Env} the local environment`,
);

export const hasattrBuiltin = new Builtin(
    function* (ctx, obj, name) {
        if (obj === null || obj === undefined) return false;
        // Reflect.has follows the prototype chain (and the class
        // prototype proxies, so multiple-inheritance attributes and
        // JS-base statics count) without running any getter.
        // attributeNames covers what is not a JS property at all:
        // module and environment bindings.
        return (
            Reflect.has(Object(obj), name as PropertyKey) ||
            attributeNames(ctx, obj).includes(String(name))
        );
    },
    TWO_ARGS_SIG,
    `Whether a value has an attribute of the given name, inherited ones included, but without reading it (so property getters do not run).
.func hasattr(obj, name)
..param {any} obj - the value to test
..param {string} name - the attribute name
..returns {boolean} whether the attribute exists`,
);

export const evalBuiltin = new Builtin(
    function* (ctx, source) {
        ctx.task.vm.emit("eval", [source]);
        if (typeof source === "string") {
            const mod = currentModule(ctx);
            const form = condenseCST(
                parseToCST(
                    source,
                    mod?.id ?? new URL("eval:"),
                    0,
                    "exprs",
                    mod?.grammar ?? backolonGrammar,
                    "exprs",
                    "BAD",
                ),
            );
            return yield* ctx.task.eval(form, ctx, []);
        }
        if (source instanceof CSTNode)
            return yield* ctx.task.eval(source, ctx, []);
        if (source instanceof Block)
            return yield* callValue(ctx, source, undefined, [], true);
        return yield* handleError(
            ctx,
            new BTypeError("backolon.eval.bad_source", [source]),
        );
    },
    ONE_ARG_SIG,
    `Evaluate source text (or a quoted form) in the current scope, with the current module's grammar, and return its value. Raises an ''eval'' audit event.
.func eval(source)
..param {string | block} source - the code to evaluate
..returns {any} the value of the last expression`,
);

function* helpText(ctx: any, obj: any): TaskGen<string> {
    if (obj == null) {
        const builtins = ctx.task.vm.builtins as Module;
        const lines = ["Builtins (help(name) for details):"];
        for (const name of attributeNames(ctx, builtins)) {
            const value = builtins.get(name);
            const doc: string | undefined =
                value?.__doc__ ?? builtins.docs.get(name);
            const first = doc?.split("\n")[0];
            const namename = yield* reprOf(ctx, name);
            lines.push(first ? `  ${namename} - ${first}` : `  ${namename}`);
        }
        return lines.join("\n");
    }
    if (obj instanceof Module) {
        const lines = [`module ${obj.id.href}`];
        for (const name of attributeNames(ctx, obj)) {
            const value = obj.get(name);
            const doc: string | undefined =
                value?.__doc__ ?? obj.docs.get(name);
            const first = doc?.split("\n")[0];
            const namename = yield* reprOf(ctx, name);
            lines.push(first ? `  ${namename} - ${first}` : `  ${namename}`);
        }
        return lines.join("\n");
    }
    if (isBackolonClass(obj)) {
        const lines = [
            `class ${obj.__name__}` +
                (obj.__bases__.length
                    ? `(${obj.__bases__.map((b) => b.__name__ ?? b.name).join(", ")})`
                    : ""),
        ];
        if (obj.__doc__) lines.push(obj.__doc__);
        for (const name of attributeNames(ctx, obj)) {
            if (
                typeof name === "string" &&
                name.startsWith("__") &&
                name !== "__init__"
            )
                continue;
            const found = lookupClassAttr(obj, name);
            const doc: string | undefined = found?.value?.__doc__;
            const first = doc?.split("\n")[0];
            const namename = yield* reprOf(ctx, name);
            lines.push(first ? `  ${namename} - ${first}` : `  ${namename}`);
        }
        return lines.join("\n");
    }
    const doc: string | undefined = obj?.__doc__;
    if (doc) return doc;
    const cls = classOf(obj);
    if (cls?.__doc__) return cls.__doc__;
    return "No documentation available.";
}

export const helpBuiltin = new Builtin(
    function* (ctx, obj) {
        return helpText(ctx, obj);
    },
    ONE_ARG_OPT_SIG,
    `Documentation for a value, as a string: its docstring, or for a module or class a listing of its members. With no argument, lists the builtins.
.func help(obj)
..param {any} [obj=undefined] - the value to describe
..returns {string} the documentation text`,
);

export const issubclassBuiltin = new Builtin(
    function* (ctx, a, b) {
        const targets = isArray(b) ? b : [b];
        if (!isClassValue(a) || !targets.every(isClassValue))
            return yield* handleError(
                ctx,
                new BTypeError("backolon.class.not_a_class", [a, b]),
            );
        return targets.some((target) => isSubclassOf(a, target));
    },
    TWO_ARGS_SIG,
    `Whether a class is a subclass of another (or of any in a list).
A class counts as a subclass of itself.
Works for Backolon and Javascript classes.
.func issubclass(a, b)
..param {class} a - the class to test
..param {class | list} b - the possible base class, or a list of classes
..returns {boolean} whether a derives from b`,
);

export const isinstanceBuiltin = new Builtin(
    function* (ctx, obj, cls) {
        const targets = isArray(cls) ? cls : [cls];
        if (!targets.every((v) => isClassValue(v)))
            return yield* handleError(
                ctx,
                new BTypeError("backolon.class.not_a_class", [obj, cls]),
            );
        return targets.some((target) => isInstanceOf(obj, target));
    },
    TWO_ARGS_SIG,
    `Whether a value is an instance of a class (or any class in a list).
Works for Backolon and Javascript classes.
.func isinstance(obj, cls)
..param {any} obj - the value to test
..param {class | list} cls - the class, or list of classes
..returns {boolean} whether obj is an instance`,
);

export const propertyBuiltin = new Builtin(
    function* (ctx, args: any[]) {
        return new Property(
            args[0] ?? null,
            args[1] ?? null,
            args[2] ?? null,
            args[3],
            { vm: ctx.task.vm, env: ctx.env },
        );
    },
    ARGUMENTS_SIG,
    `A property, installed on the class prototype as a Javascript accessor descriptor.
Reading the attribute calls fget, writing calls fset, deleting calls fdel (each with the instance as ''@''). An instance's own property of the same name shadows it. Use ''prop.setter(f)'' to add a setter after the fact.
    let x = property(fn() @_x end)
.func property(fget, fset, fdel, doc)
..returns {property} the property object`,
);

export const classmethodBuiltin = new Builtin(
    function* (ctx, fn) {
        return new ClassMethod(fn, { vm: ctx.task.vm, env: ctx.env });
    },
    ONE_ARG_SIG,
    `A class method.
When accessed through the class or an instance, ''@'' is always the class (the subclass, when accessed through one).
.func classmethod(fn)
..param {function} fn - the method
..returns {classmethod} the classmethod object`,
);

export const superBuiltin = new Builtin(
    function* (ctx, args: any[]) {
        if (args.length === 2 && isClassValue(args[0]))
            return new SuperProxy(args[0], args[1]);
        return yield* handleError(
            ctx,
            new BTypeError("backolon.class.bad_super", [args]),
        );
    },
    ARGUMENTS_SIG,
    `Continue the attribute search after a class: ''super(cls, obj).method()''.
Inside a method, the zero-argument ''super()'' form is injected by the class body and needs no arguments.
.func super(cls, obj)
..returns {super} a proxy for the next class in the search order`,
);

const builtinsCST = bkBody(builtinsAst, "core:builtins/builtins.bk");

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
            export: exportBuiltin,
            bytes: Bytes,
            callable: callableBuiltin,
            dir: dirBuiltin,
            globals: globalsBuiltin,
            locals: localsBuiltin,
            hasattr: hasattrBuiltin,
            eval: evalBuiltin,
            help: helpBuiltin,
            issubclass: issubclassBuiltin,
            isinstance: isinstanceBuiltin,
            property: propertyBuiltin,
            classmethod: classmethodBuiltin,
            super: superBuiltin,
            NotImplemented,
            Ellipsis,
            void: undefined,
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
            void: `Javascript undefined.
.value`,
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
        builtinsCST,
    );
    // Builtins is the root of everything
    (builtins.parents as any) = [];
    return builtins;
};

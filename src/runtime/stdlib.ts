import {
    BackolonError,
    BaseBackolonError,
    BSyntaxError,
    BTypeError,
    CircularImportError,
    DivideByZeroError,
    ImportError,
    KeyboardInterrupt,
    MathError,
    ModuleNotFoundError,
    NameError,
    NotImplementedError,
    RuntimeError,
    ValueError,
} from "../errors/classes";
import { ARGUMENTS_SIG, Builtin, ONE_ARG_SIG } from "../obj/builtin_function";
import { NotImplemented } from "../obj/not_implemented";
import { bool, type Callable } from "../obj/protocol";
import { Identifier, objectEntries } from "../utils";
import type { Context } from "./context";
import { Module } from "./modules/module";
import { handleError } from "./trycatch";
import type { BackolonVM } from "./vm";

export const moduleHelper = (
    vm: BackolonVM,
    modName: string,
    bindings: Record<Identifier, any>,
) => {
    const mod = vm.createAndCacheModule(new URL(modName), null);
    for (const [key, value] of objectEntries(bindings)) mod.reserve(key, value);
    return mod;
};

/** The module the calling code lexically belongs to, if any. */
const currentModule = (ctx: Context): Module | undefined =>
    ctx.env.get("__module__")[0] as Module | undefined;

/**
 * `import(spec)`: load the module at `spec` and return it. A string specifier
 * is resolved against the current module's URL first (the URL is constructed
 * here, not by the caller); a URL object is used as-is. Importing only loads
 * and returns the module -- in particular it never applies the module's grammar
 * patches (that is `use`).
 */
export const importBuiltin = new Builtin(function* (ctx, spec) {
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
}, ONE_ARG_SIG);

/**
 * `use(module)`: apply a module's recorded grammar patches to the current task.
 * Returns the module, so `use(import("..."))` chains.
 */
export const useBuiltin = new Builtin(function* (ctx, mod) {
    if (!(mod instanceof Module))
        return yield* handleError(
            ctx,
            new BTypeError("backolon.import.use_type", [mod]),
        );
    ctx.task.useModule(mod);
    return mod;
}, ONE_ARG_SIG);

/**
 * `print(...)`: the default print, writing the values to the console. An
 * embedder that wants the output elsewhere replaces this binding with its own.
 */
export const printBuiltin = new Builtin((_ctx, args) => {
    console.log(...args);
}, ARGUMENTS_SIG);

/** `bool(x)`: the truthiness protocol {@link bool} */
export const boolBuiltin = new Builtin(function* (ctx, value) {
    return yield* bool(ctx, value);
}, ONE_ARG_SIG);

/** `sys.add_audit_hook(hook)`: see {@link BackolonVM.addAuditHook}. */
export const addAuditHookBuiltin = new Builtin((ctx, hook) => {
    ctx.task.vm.addAuditHook(hook as Callable<any, any>);
}, ONE_ARG_SIG);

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
);

/**
 * Make the builtins module: the fallback scope of every module, holding the
 * names a program can always see. An embedder may replace the whole module (the
 * test harness does, to capture `print`), or rebind single names on it.
 */
export const createBuiltinsModule = (vm: BackolonVM) => {
    const builtins = moduleHelper(vm, "core:builtins", {
        __main__: false,
        import: importBuiltin,
        use: useBuiltin,
        print: printBuiltin,
        bool: boolBuiltin,
        NotImplemented,
        URL,
        RuntimeError,
        KeyboardInterrupt,
        BackolonError,
        BaseBackolonError,
        TypeError: BTypeError,
        ValueError,
        NameError,
        SyntaxError: BSyntaxError,
        NotImplementedError,
        ImportError,
        ModuleNotFoundError,
        CircularImportError,
        MathError,
        DivideByZeroError,
    });
    // Builtins is the root of everything
    (builtins as any).parents = [];
    return builtins;
};

/**
 * Make and register the `sys` module (`core:sys`): the registry of loaded
 * modules, and the audit-hook entry point. Scripts reach it with
 * `import("core:sys")`, like any other module.
 */
export const createSysModule = (vm: BackolonVM) =>
    moduleHelper(vm, "core:sys", {
        __main__: false,
        modules: vm.modules,
        add_audit_hook: addAuditHookBuiltin,
        audit: raiseAuditEventBuiltin,
    });

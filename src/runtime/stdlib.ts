import packageJSON from "../../package.json" with { type: "json" };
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
import type { Documented } from "../doc";
import { Builtin, ONE_ARG_SIG, Signature } from "../obj/builtin_function";
import { NotImplemented } from "../obj/not_implemented";
import { bool, type Callable } from "../obj/protocol";
import { Identifier, objectEntries, Writable } from "../utils";
import { Module, currentModule } from "./modules/module";
import { handleError } from "./trycatch";
import type { BackolonVM } from "./vm";

export const moduleHelper = <T extends Identifier>(
    vm: BackolonVM,
    modName: string,
    bindings: Record<T, any>,
    docs: Partial<Record<T, string>> = {},
) => {
    const mod = vm.createAndCacheModule(new URL(modName), null);
    for (const [key, value] of objectEntries(bindings)) mod.reserve(key, value);
    for (const [key, doc] of objectEntries(docs as Record<T, string>)) {
        if (doc === undefined) continue;
        mod.docs.set(key, doc);
        // Try to set member.__doc__ if possible
        const value = bindings[key];
        if (
            value !== null &&
            (typeof value === "object" || typeof value === "function") &&
            Object.isExtensible(value) &&
            (value as Documented).__doc__ === undefined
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
 * `use(module)`: apply a module's recorded grammar patches to the current
 * scope. Returns the module, so `use(import("..."))` chains.
 */
export const useBuiltin = new Builtin(function* (ctx, mod) {
    if (!(mod instanceof Module))
        return yield* handleError(
            ctx,
            new BTypeError("backolon.import.use_type", [mod]),
        );
    if (mod.frozen)
        return yield* handleError(
            ctx,
            new RuntimeError("backolon.import.frozen", []),
        );
    currentModule(ctx)!.includeSyntax(mod);
    return mod;
}, ONE_ARG_SIG);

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
);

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

export const createBuiltinsModule = (vm: BackolonVM) => {
    const builtins = moduleHelper(vm, "core:builtins", {
        import: importBuiltin,
        use: useBuiltin,
        print: printBuiltin,
        input: inputBuiltin,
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
    (builtins.parents as any) = [];
    builtins.unshadowables.clear();
    return builtins;
};

/** The version of this Backolon implementation. */
const VERSION = packageJSON.version;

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
    return moduleHelper(vm, "core:sys", {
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
    });
};

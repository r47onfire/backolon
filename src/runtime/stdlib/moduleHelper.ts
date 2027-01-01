import type { CSTNode } from "@r47onfire/nebula";
import { isArray } from "lib0/array";
import { keys } from "lib0/object";
import { NativelyCallable } from "../../obj/builtin_function";
import { Identifier, objectEntries } from "../../utils";
import { LazyBuiltinModule } from "../modules/module";
import type { BackolonVM } from "../vm";
import type { BkBody } from "./bkBody";

/**
 * Create and cache a builtin module from native `bindings` (installed as
 * constants, with `docs`), optionally with a Backolon body supplied as a thunk
 * returning its parsed CST -- the shape the .bk plugin's lazy exports take. The
 * body is run on first import.
 *
 * `exports` seeds the module's export list; by default every native binding is
 * exported. Pass an explicit list to export only some native bindings (the
 * Backolon body can still export() more of its own).
 */
export const moduleHelper = <T extends Identifier>(
    vm: BackolonVM,
    modName: string,
    bindings: Record<T, any>,
    docs: Partial<Record<T, string>> = {},
    loadBody?: BkBody,
    exports: Iterable<string> = keys(bindings),
): LazyBuiltinModule => {
    // register the .bk text under the URL its spans actually name
    // (core:... unbundled, frozen://... bundled), so an error inside a
    // builtin written in Backolon shows its source line like any file
    const body =
        loadBody &&
        (() => {
            const [ast, source] = loadBody;
            const cst = ast();
            vm.registerSource(cst.span.file as URL, source());
            return cst;
        });
    const mod = vm.cacheModule(
        new LazyBuiltinModule(
            vm.builtins ? [vm.builtins] : [],
            new URL(modName),
            null,
            body,
        ),
    );
    for (const [key, value] of objectEntries(bindings)) {
        mod.const(key, value);
        // Name native callables for their binding, as assignment through a
        // NameRef would, so traceback frames can name the builtin called.
        if (value instanceof NativelyCallable && typeof key === "string")
            value.name ??= key;
    }
    mod.export(exports);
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
            Reflect.defineProperty(value, "__doc__", {
                value: doc,
                enumerable: false,
            });
    }
    return mod;
};

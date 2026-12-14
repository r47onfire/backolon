import type { CSTNode } from "@r47onfire/nebula";
import type { Documented } from "../../doc";
import { Identifier, objectEntries, Writable } from "../../utils";
import { LazyBuiltinModule } from "../modules/module";
import type { BackolonVM } from "../vm";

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

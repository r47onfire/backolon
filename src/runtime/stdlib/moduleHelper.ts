import type { CSTNode } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { keys } from "lib0/object";
import { readFileSync } from "node:fs";
import { backolonGrammar } from "../builtins/grammar";
import { parseBackolon } from "../../parse";
import type { Documented } from "../../doc";
import { NativelyCallable } from "../../obj/builtin_function";
import { Identifier, objectEntries, Writable } from "../../utils";
import { LazyBuiltinModule } from "../modules/module";
import type { BackolonVM } from "../vm";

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
    loadBody?: () => CSTNode<any>,
    exports: Iterable<string> = keys(bindings),
): LazyBuiltinModule => {
    const mod = vm.cacheModule(
        new LazyBuiltinModule(
            vm.builtins ? [vm.builtins] : [],
            new URL(modName),
            null,
            loadBody,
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
            (value as Writable<Documented>).__doc__ = doc;
    }
    return mod;
};

/**
 * The loadBody thunk for a module written in Backolon: pass the `.bk` import
 * and the module's URL. Bundled, the .bk plugin already turned the file into a
 * frozen CST and its lazy export is the thunk; unbundled, the import is the
 * file's path, parsed here at most once per process (parsing per VM wastes a
 * LOT of time, especially in tests that create a new VM per test). The two
 * shapes are told apart by type, so a consumer bundling Backolon from
 * node_modules needs no build-time define to select the bundled path.
 */
export const bkBody = (bkAst: unknown, url: string): (() => CSTNode<any>) => {
    if (typeof bkAst !== "string") return bkAst as () => CSTNode<any>;
    let cached: CSTNode<any> | undefined;
    return () =>
        (cached ??= condenseCST(
            parseBackolon(
                readFileSync(bkAst, "utf8"),
                new URL(url),
                0,
                "exprs",
                backolonGrammar,
                "exprs",
            ),
        ));
};

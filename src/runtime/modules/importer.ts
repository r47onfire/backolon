import { CSTNode } from "@r47onfire/nebula";
import {
    CircularImportError,
    ImportError,
    ModuleNotFoundError,
} from "../../errors/classes";
import type { Context } from "../context";
import { handleError } from "../trycatch";
import type { TaskGen } from "../vm";
import { Finder } from "./finder";
import { JSModule } from "./jsmod";
import {
    BackolonSourceModuleLoader,
    JavascriptModuleLoader,
    JSONModuleLoader,
    Loader,
} from "./loader";
import { LazyBuiltinModule, Module } from "./module";
import { Resolver } from "./resolver";

/** Shared: loaders are stateless. Pass your own array to customize. */
const DEFAULT_LOADERS: Loader[] = [
    new JavascriptModuleLoader(),
    new JSONModuleLoader(),
    new BackolonSourceModuleLoader(),
];

/**
 * Coordinates the whole module-loading pipeline: a {@link Resolver} expands an
 * import specifier into candidate URLs, {@link Finder}s fetch the winning
 * candidate's contents, and a {@link Loader} turns those contents into a running
 * {@link Module} in the VM.
 */
export class Importer {
    constructor(
        public resolver: Resolver,
        public finders: Finder[],
        public loaders: Loader[] = DEFAULT_LOADERS,
    ) {}
    /**
     * Pushes the required opcodes to the stack to load the module at the given
     * URL and leave the {@link Module} on the stack.
     */
    *loadModule(
        ctx: Context,
        parent: Module | null,
        path: URL,
        asMain: boolean,
    ): TaskGen<Module> {
        for (const resolved of this.resolver.resolve(path)) {
            let m = ctx.task.vm.getModule(resolved);
            if (m) {
                if (m instanceof LazyBuiltinModule && !m.loaded && !m.parent) {
                    // first import of a lazy builtin module: run its body
                    // now, with parent set so a body importing itself (or a
                    // chain back to it) reads as a circular import below
                    m.parent = parent ?? m;
                    try {
                        yield* m.ensureLoaded(ctx);
                    } finally {
                        m.parent = null;
                    }
                    return m;
                }
                if (asMain) {
                    return yield* handleError(
                        ctx,
                        new CircularImportError("backolon.import.main_cycle"),
                    );
                }
                if (m.parent) {
                    let m2: Module | null | boolean = parent;
                    const culprits: Module[] = [m];
                    while (m2 instanceof Module && m2 !== m) {
                        culprits.push(m2);
                        m2 = m2.parent;
                    }
                    return yield* handleError(
                        ctx,
                        new CircularImportError("backolon.import.circular", [
                            culprits.map((c) => c.id.href),
                        ]),
                    );
                }
                return m;
            }
            if (yield* this.#get(ctx, resolved, "stat")) {
                for (const loader of this.loaders) {
                    const g = loader.match(resolved);
                    if (g) {
                        m = ctx.task.vm.createAndCacheModule(resolved, parent);
                        m.reserve("__main__", asMain);
                        yield* g.load(ctx, m, resolved, this);
                        m.parent = null;
                        return m;
                    }
                }
            }
        }
        return (yield* handleError(
            ctx,
            new ModuleNotFoundError("backolon.import.not_found", [path.href]),
        )) as Module;
    }
    /**
     * Dispatches a fetch operation to the first finder that
     * {@link Finder.match matches} `path`. If no finder does, the
     * ModuleNotFoundError goes through {@link handleError}: a handler that
     * resumes supplies the value the fetch would have produced.
     */
    *#get<T extends "getBytes" | "getText" | "getJSON" | "getImport" | "stat">(
        ctx: Context,
        path: URL,
        method: T,
    ): TaskGen<any> {
        for (const finder of this.finders) {
            const f = finder.match(path);
            if (f) return yield* f[method](ctx, path) as any;
        }
        return yield* handleError(
            ctx,
            new ImportError("backolon.import.unresolvable", [path.href]),
        ) as any;
    }
    /** The raw bytes of the file at `path`, via the matching finder. */
    *getBytes(ctx: Context, path: URL): TaskGen<Uint8Array> {
        return yield* this.#get(ctx, path, "getBytes");
    }
    /** The file at `path` as text, via the matching finder. */
    *getText(ctx: Context, path: URL): TaskGen<string> {
        return yield* this.#get(ctx, path, "getText");
    }
    /** The file at `path`, parsed from whatever format, into a CST node */
    *getJSON(ctx: Context, path: URL): TaskGen<CSTNode<any>> {
        return yield* this.#get(ctx, path, "getJSON");
    }
    /** The file at `path`, imported as a JS module, via the matching finder. */
    *getImport(ctx: Context, path: URL): TaskGen<JSModule> {
        return yield* this.#get(ctx, path, "getImport");
    }
}

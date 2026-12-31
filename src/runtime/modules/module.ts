import { applyGrammarPatches, CSTNode, Memo } from "@r47onfire/nebula";
import type { Documented } from "../../doc";
import { AttributeError, CircularImportError } from "../../errors/classes";
import { HasRepr } from "../../obj";
import { Builtin, NO_ARGS_SIG, ONE_ARG_SIG } from "../../obj/builtin_function";
import { type Identifier, prototypeDefaults } from "../../utils";
import { backolonGrammar } from "../builtins";
import { Context } from "../context";
import { Env } from "../env";
import type { moduleHelper } from "../stdlib/moduleHelper";
import { handleError } from "../trycatch";
import type { BackolonVM, TaskGen } from "../vm";
import type { PatchOp } from "./patch";

/** The module the calling code lexically belongs to, if any. */
export const currentModule = (ctx: Context): Module | undefined =>
    ctx.env.get("__module__") as Module | undefined;

/**
 * A Backolon module: one loaded (or still loading) source file, with its own
 * global environment, its identity URL, and its named exports. Modules are
 * created and cached by {@link BackolonVM.createAndCacheModule}.
 */
export class Module extends Env implements HasRepr {
    /**
     * The grammar patches this module declares, in declaration order. Importing
     * a module only records them; a task applies them explicitly (see
     * {@link includeSyntax}), which actually changes the grammar for that
     * task.
     */
    #patches: PatchOp[] | undefined;
    get patches(): PatchOp[] {
        return (this.#patches ??= []);
    }
    /**
     * Docstrings for this module's members that do not carry their own
     * {@link Documented.__doc__} -- plain values cannot hold a property, and
     * frozen or host-owned values should not be mutated -- recorded by
     * {@link moduleHelper}. Callable members carry their docstring on
     * themselves instead; this map is only for the rest.
     */
    #docs: Map<Identifier, string> | undefined;
    get docs(): Map<Identifier, string> {
        return (this.#docs ??= new Map());
    }
    /**
     * Names exported from this module: {@link export} calls add to it, and
     * {@link moduleHelper} seeds it for host modules (default: every native
     * binding). Default: some of the reserved dunders.
     */
    exports: Set<Identifier> = new Set([
        "__module__",
        "__name__",
        "__argv__",
        "__grammar__",
        "__memo__",
        "__frozen__",
        "__all__",
    ]);
    /** Whether name may be read from outside this module. */
    isExported(name: Identifier): boolean {
        return this.exports.has(name);
    }
    /** Record export() declarations. */
    export(names: Iterable<Identifier>): void {
        for (const name of names) this.exports.add(name);
    }
    /**
     * This is used to detect and throw a "circular import!" error when
     * attempting to do something (access properties, etc) of a module when it's
     * not finished loading.
     */
    parent: Module | null;
    constructor(
        builtins: Env[],
        public id: URL,
        parent: Module | null,
        /**
         * What relative import specifiers in this module resolve against.
         * Usually the module's own id; directoryless code (a CLI -c/-e
         * string, stdin) has a synthetic id like `cli:-e` that no relative
         * URL can resolve against, so it passes the working directory here
         * instead.
         */
        public baseURL: URL = id,
    ) {
        super(builtins);
        this.parent = parent;
        this.reserve("__module__", this);
        this.reserve("__name__", id);
        // The query parameters the module was imported with
        // (import("foo.bk?x=1")), the same URLSearchParams a JS module's
        // setup() receives. Empty when the import had no query.
        this.reserve("__argv__", id.searchParams);
        this.reserve("__all__", this.exports);
        this.grammar = backolonGrammar;
        this.memo = {};
        this.frozen = false;
    }

    get grammar() {
        return this.get("__grammar__") as typeof backolonGrammar;
    }

    set grammar(g: typeof backolonGrammar) {
        this.reserve("__grammar__", g);
    }

    get memo() {
        return this.get("__memo__") as Memo<any>;
    }

    set memo(g: Memo<any>) {
        this.reserve("__memo__", g);
    }

    get frozen() {
        return this.get("__frozen__") as boolean;
    }

    set frozen(g: boolean) {
        this.reserve("__frozen__", g);
    }

    /** Apply another module's recorded grammar patches to this one. */
    includeSyntax(module: Module): void {
        if (module.patches.length === 0) return;
        this.grammar = applyGrammarPatches(this.grammar, module.patches);
        this.memo = {};
    }
    /** Member access from outside checks the export list. */
    declare __getattribute__: Builtin<any, any>;
    declare __repr__: Builtin<any, any>;
    static {
        prototypeDefaults(this, {
            __getattribute__: new Builtin(function* (
                this: Module,
                ctx,
                name: any,
            ) {
                if (
                    this.has(name) &&
                    !this.isExported(name) &&
                    currentModule(ctx) !== this
                )
                    return yield* handleError(
                        ctx,
                        new AttributeError("backolon.eval.not_exported", [
                            this.id.href,
                            name,
                        ]),
                    );
                const { 0: value, 1: exists } = this.getC(name);
                if (exists) return value;
                if (Reflect.has(this, name)) {
                    const result = Reflect.get(this, name);
                    return typeof result === "function"
                        ? result.bind(this)
                        : result;
                }
                return yield* handleError(
                    ctx,
                    new AttributeError("backolon.eval.no_attribute", [
                        this,
                        name,
                    ]),
                );
            }, ONE_ARG_SIG),
            __repr__: new Builtin(function* (this: Module) {
                return `<module ${this.id.href}>`;
            }, NO_ARGS_SIG),
        });
    }
}

const enum LazyLoadState {
    unloaded,
    loading,
    loaded,
}

/**
 * A builtin module whose Backolon body is loaded lazily: the native bindings
 * are installed up front by the Javascript bundle, but the body -- supplied as
 * a thunk returning its parsed CST, the shape the .bk plugin's lazy exports
 * take -- is only called for and run the first time the module is imported.
 * That allows split TS+Backolon modules, and pure-Backolon ones (no native
 * bindings at all), without paying to deserialize or run bodies nobody
 * imports.
 *
 * Bindings the body defines become constants, like the native ones. If the body
 * throws, the module stays unloaded and a later import retries from the thunk
 * (bindings defined before the throw remain).
 */
export class LazyBuiltinModule extends Module {
    #loadBody: (() => CSTNode<any>) | undefined;
    #state: LazyLoadState;
    constructor(
        builtins: Env[],
        id: URL,
        parent: Module | null,
        loadBody?: () => CSTNode<any>,
    ) {
        super(builtins, id, parent);
        this.#loadBody = loadBody;
        this.#state = loadBody ? LazyLoadState.unloaded : LazyLoadState.loaded;
    }
    /** Whether the Backolon body has run to completion. */
    get loaded(): boolean {
        return this.#state === LazyLoadState.loaded;
    }
    /**
     * Run the body if it has not run yet. Called by the importer on first
     * import; re-entering while the body is running (the body importing itself,
     * directly or through a chain the importer did not catch) is a circular
     * import.
     */
    *ensureLoaded(ctx: Context): TaskGen<void> {
        if (this.#state === LazyLoadState.loaded) return;
        if (this.#state === LazyLoadState.loading)
            throw new CircularImportError("backolon.import.circular", [
                [this.id.href],
            ]);
        this.#state = LazyLoadState.loading;
        try {
            yield* ctx.task.eval(this.#loadBody!(), ctx.setEnv(this), []);
        } catch (e) {
            this.#state = LazyLoadState.unloaded;
            throw e;
        }
        this.bindings.keys().forEach((key) => this.constants.add(key));
        this.#loadBody = undefined;
        this.#state = LazyLoadState.loaded;
    }
}

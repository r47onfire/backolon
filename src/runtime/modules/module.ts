import { applyGrammarPatches, CSTNode, Memo } from "@r47onfire/nebula";
import { CircularImportError } from "../../errors/classes";
import type { Documented } from "../../doc";
import type { Identifier } from "../../utils";
import { backolonGrammar } from "../builtins";
import { Env } from "../env";
import type { BackolonVM } from "../vm";
import type { PatchOp } from "./patch";
import { Context } from "../context";
import type { TaskGen } from "../vm";

/** The module the calling code lexically belongs to, if any. */
export const currentModule = (ctx: Context): Module | undefined =>
    ctx.env.get("__module__")[0] as Module | undefined;

/**
 * A Backolon module: one loaded (or still loading) source file, with its own
 * global environment, its identity URL, and its named exports. Modules are
 * created and cached by {@link BackolonVM.createAndCacheModule}.
 */
export class Module extends Env {
    /**
     * The grammar patches this module declares, in declaration order. Importing
     * a module only records them; a task applies them explicitly (see
     * {@link includeSyntax}), which actually changes the grammar for that
     * task.
     */
    patches: PatchOp[] = [];
    /**
     * Docstrings for this module's members that do not carry their own
     * {@link Documented.__doc__} -- plain values cannot hold a property, and
     * frozen or host-owned values should not be mutated -- recorded by
     * moduleHelper. Callable members carry their docstring on themselves
     * instead; this map is only for the rest.
     */
    docs: Map<Identifier, string> = new Map();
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
    ) {
        super(builtins);
        this.parent = parent;
        this.reserve("__module__", this);
        this.reserve("__name__", id);
        // The query parameters the module was imported with
        // (import("foo.bk?x=1")), the same URLSearchParams a JS module's
        // setup() receives. Empty when the import had no query.
        this.reserve("__argv__", id.searchParams);
        this.grammar = backolonGrammar;
        this.memo = {};
        this.frozen = false;
    }

    get grammar() {
        return this.get("__grammar__")[0] as typeof backolonGrammar;
    }

    set grammar(g: typeof backolonGrammar) {
        this.reserve("__grammar__", g);
    }

    get memo() {
        return this.get("__memo__")[0] as Memo<any>;
    }

    set memo(g: Memo<any>) {
        this.reserve("__memo__", g);
    }

    get frozen() {
        return this.get("__frozen__")[0] as boolean;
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
            throw new CircularImportError("backolon.import.circular", [[this]]);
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

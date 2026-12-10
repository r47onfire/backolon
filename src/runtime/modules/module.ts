import { applyGrammarPatches, Memo } from "@r47onfire/nebula";
import type { Documented } from "../../doc";
import type { Identifier } from "../../utils";
import { backolonGrammar } from "../builtins";
import { Env } from "../env";
import type { BackolonVM } from "../vm";
import type { PatchOp } from "./patch";
import { Context } from "../context";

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

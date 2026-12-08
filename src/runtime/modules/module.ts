import { Env } from "../env";
import type { BackolonVM } from "../vm";
import type { PatchOp } from "./patch";

/**
 * A Backolon module: one loaded (or still loading) source file, with its own
 * global environment, its identity URL, and its named exports. Modules are
 * created and cached by {@link BackolonVM.createAndCacheModule}.
 */
export class Module extends Env {
    /**
     * The grammar patches this module declares, in declaration order. Importing
     * a module only records them; a task applies them explicitly (see
     * {@link Task.useModule}), which actually changes the grammar for that task.
     */
    patches: PatchOp[] = [];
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
        this.addUnshadowableFast("__module__", this);
        this.addUnshadowableFast("__name__", id);
    }
}

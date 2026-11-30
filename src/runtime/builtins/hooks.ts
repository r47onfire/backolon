import type { Callable, Signature } from "../../obj";
import type { FormFunc } from "../vm";

export interface BackolonGrammarHooks {
    /** Handler to handle when this grammar node is evaluated. */
    run?: FormFunc;
    /**
     * Flag to note to a parent node that the result of evaluating this node is
     * safe to cache.
     */
    pure?: boolean;
    /** Handler to handle when this node is assigned to. */
    assign?: Callable<Signature<["env", "target", "value", "create"]>, any>;
}

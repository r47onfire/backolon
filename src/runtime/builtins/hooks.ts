import type { Callable, Signature } from "../../obj";

export interface BackolonGrammarHooks {
    /**
     * Handler to handle when this grammar node is evaluated. The single
     * argument is the node being evaluated.
     */
    run?: Callable<Signature<["node"]>, any>;
    /**
     * Flag to note to a parent node that the result of evaluating this node is
     * safe to cache.
     */
    pure?: boolean;
    /**
     * Handler to handle when this node is assigned to.
     *
     * The parameters are:
     *
     * - The target expression that is being assigned
     * - The value being assigned
     * - Flag indicating if the value is evaluated yet or is still a CST node
     * - The environment in which new variables should be declared (null if it's
     *   assignment and not declaration)
     */
    assign?: Callable<Signature<["target", "value", "isRaw", "env"]>, any>;
}

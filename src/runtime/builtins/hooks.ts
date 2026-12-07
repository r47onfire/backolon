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
     * Flag to note to `quote` that this form is a literal and is safe to ignore
     * quoting.
     */
    literal?: boolean;
    /**
     * Handler to handle when this node is the target of an assignment or a
     * declaration and the value being distributed is composite: the form knows
     * how the value's parts correspond to its subpatterns.
     *
     * The parameters are:
     *
     * - The target expression that is being assigned or declared into
     * - The (already evaluated) value being destructured
     * - Whether new variables should be declared (true for a declaration, false
     *   for an assignment)
     *
     * An implementation distributes the value by calling `destructure` (in
     * builtins/destructure.ts) on each subpattern with the corresponding part
     * of the value. A node with no destructure handler is treated as a single
     * target: it is resolved to a reference and the whole value is written
     * through it.
     */
    destructure?: Callable<
        Signature<["node", "value", "create"], never, [], never>,
        any
    >;
}

import type { Callable, Signature } from "../../obj";

export interface BackolonGrammarHooks {
    /**
     * Documentation for this grammar rule, in the docstring format
     * {@link parseDoc} parses: summary paragraphs, then `.parent` / `.operator`
     * tags organizing the rule for the docs. Surface forms are derived from the
     * definition itself, not restated here. This is what `help`, completion
     * popups, and the website's syntax reference read.
     */
    doc?: string;
    /**
     * Handler to handle when this grammar node is evaluated, called as
     * `run(node, ctx)` when its signature accepts two arguments, or the node
     * only when the signature only accepts one argument. The context is the
     * evaluation Context itself: ctx.env is the evaluation's environment (the
     * lexical environment for a module grammar, the Grammar.eval env for an
     * isolated one), ctx.grammar/ctx.rules the dispatching grammar, and
     * ctx.eval/ctx.tail_eval evaluate child nodes in the same grammar and
     * environment.
     */
    run?: Callable<any, any>;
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
    /**
     * Handler to resolve this node as an assignment target into a tree of
     * references shaped like the target. It's the mirror image of
     * `destructure`, used by old-assignment (`<-`) so the target is resolved
     * once, read for its old value, and written through the same references. A
     * composite pattern captures each subpattern (by calling `captureTarget` in
     * builtins/destructure.ts) and assembles the results into the pattern's
     * shape -- a list of captures for a list pattern, an object of captures by
     * key for a map pattern. A node with no capture handler is a single
     * location, resolved to its reference.
     *
     * The single parameter is the target expression being resolved.
     */
    capture?: Callable<Signature<["node"], never, [], never>, any>;
}

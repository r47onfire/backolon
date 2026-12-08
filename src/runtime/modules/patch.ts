import {
    AltSelector,
    AmbiguousError,
    applyGrammarPatches as applyNebulaPatches,
    GrammarPatchError,
    LastAltError,
    NoAltError,
    NoRuleError,
    RuleExistsError,
    type Grammar,
    type PatchOp as NebulaPatchOp,
} from "@r47onfire/nebula";
import { RuntimeError } from "../../errors/classes";
import type { BackolonGrammarHooks } from "../builtins/hooks";

/** A selector in the short form used in error messages. */
export const describeAltSelector = (sel: AltSelector): string =>
    "rule" in sel
        ? `rule(${sel.rule})`
        : "kind" in sel
          ? `kind(${sel.kind})`
          : `payload(${JSON.stringify(sel.payload)})`;

/**
 * A recorded grammar patch, as declared by a module (see
 * {@link Module.patches}): Nebula's patch operations over Backolon's
 * grammar-entry metadata.
 */
export type PatchOp = NebulaPatchOp<string, BackolonGrammarHooks>;

/**
 * Apply a list of patch operations to a grammar, producing a new one. The
 * engine itself lives in Nebula ({@link applyNebulaPatches}); this wrapper only
 * translates its {@link GrammarPatchError}s into Backolon errors.
 */
export const applyGrammarPatches = <R extends string>(
    grammar: Grammar<R, BackolonGrammarHooks>,
    ops: readonly PatchOp[],
): Grammar<R, BackolonGrammarHooks> => {
    try {
        return applyNebulaPatches(grammar, ops);
    } catch (e) {
        if (e instanceof RuleExistsError)
            throw new RuntimeError("backolon.grammar.rule_exists", [e.rule]);
        if (e instanceof NoRuleError)
            throw new RuntimeError("backolon.grammar.no_such_rule", [e.rule]);
        if (e instanceof NoAltError)
            throw new RuntimeError("backolon.grammar.no_alternative", [
                e.rule,
                describeAltSelector(e.selector!),
            ]);
        if (e instanceof AmbiguousError)
            throw new RuntimeError("backolon.grammar.ambiguous_alternative", [
                e.rule,
                describeAltSelector(e.selector!),
            ]);
        if (e instanceof LastAltError)
            throw new RuntimeError("backolon.grammar.last_alternative", [
                e.rule,
            ]);
        throw e;
    }
};

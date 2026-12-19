import { autopropertyDeep, type NestedCatalog } from "@r47onfire/lyra";
import { CSTNode } from "@r47onfire/nebula";
import { last } from "lib0/array";
import type { Module } from "../runtime/modules/module";
import { Identifier } from "../utils";

/**
 * Message key -> offense tuple. An interface (not a type alias) so host
 * programs can add their own keys by declaration merging.
 */
export interface BackolonErrorArgs {
    "backolon.variable.nonexistent": [name: string];
    "backolon.variable.readonly": [name: string];
    "backolon.variable.unshadowable": [name: string];
    "backolon.variable.invalid_assignment": [target: any];
    "backolon.variable.invalid_declaration": [target: any];
    "backolon.variable.destructure_mismatch": [value: any];
    "backolon.operator.binary.incompatible_types": [
        op: string,
        left: any,
        right: any,
    ];
    "backolon.operator.divide_by_zero": [left: any, right: any];
    "backolon.operator.result_too_big": [];
    "backolon.operator.unary.wrong_type": [op: string, obj: any];
    "backolon.operator.compare.wrong_type": [op: string, left: any, right: any];
    "backolon.operator.compare.unorderable": [left: any, right: any];
    "backolon.call.not_callable": [obj: any];
    "backolon.call.not_constructible": [obj: any];
    "backolon.call.implemented_by_self": [obj: any, parents: any[]];
    "backolon.call.duplicate_argument": [name: Identifier];
    "backolon.call.lazy_computed": [name: Identifier];
    "backolon.call.missing_argument": [name: Identifier];
    "backolon.call.too_many_arguments": [];
    "backolon.call.unknown_keyword": [name: Identifier];
    "backolon.call.no_such_option": [name: Identifier, options: Identifier[]];
    "backolon.call.kw_splat.not_a_mapping": [obj: any];
    "backolon.call.kw_splat.lazy_computed": [obj: any];
    "backolon.call.bad_parameter": [node: CSTNode<any>];
    "backolon.block.not_a_mapping": [obj: any];
    "backolon.trycatch.invalid_guard": [guard: any];
    "backolon.trycatch.resume_without_site": [error: any];
    "backolon.always.not_a_name": [form: CSTNode<any>];
    "backolon.eval.unknown_cst_type": [node: CSTNode<any>];
    "backolon.eval.cst_type_not_runnable": [node: CSTNode<any>];
    "backolon.eval.not_a_cst_node": [obj: any];
    "backolon.eval.async": [];
    "backolon.eval.yield_outside_generator": [];
    "backolon.generator.not_a_function": [obj: any];
    "backolon.eval.not_iterable": [obj: any];
    "backolon.eval.no_this": [];
    "backolon.eval.no_super": [];
    "backolon.eval.stale_control": [name: string, ownerKind: string];
    "backolon.eval.no_attribute": [obj: any, name: string];
    "backolon.eval.no_key": [obj: any, key: any];
    "backolon.eval.index_out_of_range": [obj: any, index: any];
    "backolon.throw.not_an_error": [obj: any];
    "backolon.macro.not_a_form": [obj: any];
    "backolon.del.not_a_reference": [obj: any];
    "backolon.eval.not_exported": [module: string, name: string];
    "backolon.export.invalid": [obj: any];
    "backolon.export.not_module_level": [name: string];
    "backolon.eval.no_length": [obj: any];
    "backolon.eval.bad_length": [obj: any, bad: any];
    "backolon.eval.not_a_boolean": [obj: any, bad: any];
    "backolon.eval.mixed_list_and_map": [];
    "backolon.eval.quasiquote.too_many_unquotes": [node: CSTNode<any>];
    "backolon.eval.quasiquote.bad_splice": [obj: any];
    "backolon.eval.panic": [e: any];
    "backolon.eval.recursion_limit": [];
    "backolon.eval.step_limit": [limit: number];
    "backolon.syntax.unparsed": [node: CSTNode<any>];
    "backolon.syntax.fatal": [message: string, node: CSTNode<any>];
    "backolon.eval.ellipsis_truthiness": [];
    "backolon.eval.not_implemented_truthiness": [];
    "backolon.eval.not_deletable": [obj: any];
    "backolon.string.unknown_escape": [esc: any];
    "backolon.regex.invalid": [pattern: string, flags: string, reason: string];
    "backolon.import.main_cycle": [];
    "backolon.import.circular": [culprits: Module[]];
    "backolon.import.unresolvable": [url: URL];
    "backolon.import.not_found": [url: URL];
    "backolon.import.specifier_type": [spec: any];
    "backolon.import.use_type": [obj: any];
    "backolon.import.frozen": [];
    "backolon.grammar.rule_exists": [name: string];
    "backolon.grammar.not_an_entry": [value: any];
    "backolon.grammar.no_such_rule": [name: string];
    "backolon.grammar.no_alternative": [rule: string, selector: string];
    "backolon.grammar.ambiguous_alternative": [rule: string, selector: string];
    "backolon.grammar.last_alternative": [rule: string];
    "backolon.grammar.bad_reader_macro_name": [name: string];
    "backolon.grammar.bad_regex": [pattern: any];
    "backolon.grammar.bad_rule": [obj: any];
    "backolon.repr.not_a_string": [obj: any];
    "backolon.class.not_callable": [name: string];
    "backolon.class.bad_new": [name: string];
    "backolon.class.no_init": [name: string];
    "backolon.class.bad_base": [base: any];
    "backolon.class.bad_super": [args: any];
    "backolon.class.super_no_class": [obj: any];
    "backolon.class.not_a_class": [a: any, b: any];
    "backolon.class.no_getter": [];
    "backolon.class.no_setter": [];
    "backolon.class.no_deleter": [];
    "backolon.vars.no_vars": [obj: any];
    "backolon.eval.bad_source": [source: any];
}

export type BackolonErrorMessageKey = keyof BackolonErrorArgs;

type BackolonKey = Extract<BackolonErrorMessageKey, `backolon.${string}`>;

/**
 * The English message strings, nested by key. Authored flat so every key is
 * checked against BackolonErrorArgs (missing/excess messages are type errors),
 * then nested through autopropertyDeep. Host programs merge their own catalogs
 * (e.g. Nova's "nova.*" keys) into this tree with mergeNamespace from Lyra.
 */
export const english = ((
    flat: Record<BackolonKey, string>,
): NestedCatalog<BackolonKey> => {
    const root = autopropertyDeep<Record<string, any>>();
    const keys = Object.keys(flat) as BackolonKey[];
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i]!;
        const parts = key.split(".");
        let node = root;
        for (let j = 0; j < parts.length - 1; j++) node = node[parts[j]!];
        const leaf = last(parts);
        if (Object.hasOwn(node, leaf))
            throw new Error(`message key conflict at ${key}`);
        node[leaf] = flat[key];
    }
    return root as NestedCatalog<BackolonKey>;
})({
    "backolon.variable.nonexistent": "variable {0} not found",
    "backolon.variable.readonly": "{0} is a constant",
    "backolon.variable.unshadowable": "{0} is special and cannot be shadowed",
    "backolon.variable.invalid_assignment": "cannot assign to {0|type}",
    "backolon.variable.invalid_declaration": "cannot declare {0|type}",
    "backolon.variable.destructure_mismatch": "cannot destructure {0|type}",
    "backolon.operator.binary.incompatible_types":
        "unsupported operation {0} for {1|type} and {2|type}",
    "backolon.operator.divide_by_zero": "attempted division by zero",
    "backolon.operator.result_too_big": "result is too large to represent",
    "backolon.operator.unary.wrong_type":
        "unsupported operation {0} on {1|type}",
    "backolon.operator.compare.wrong_type":
        "cannot compare {1|type} and {2|type}",
    "backolon.operator.compare.unorderable":
        "{0|type} and {1|type} can't be ordered",
    "backolon.call.not_callable": "{0|type} is not callable",
    "backolon.call.not_constructible": "{0|type} is not a constructor",
    "backolon.call.implemented_by_self":
        "{0} cannot be its own call implementation",
    "backolon.call.duplicate_argument": "duplicate keyword argument {0}",
    "backolon.call.lazy_computed":
        "cannot unpack iterable into lazy parameter {0}",
    "backolon.call.missing_argument": "missing value for required argument {0}",
    "backolon.call.too_many_arguments": "too many arguments",
    "backolon.call.unknown_keyword": "unknown keyword argument {0}",
    "backolon.call.no_such_option":
        "{1.length|switch{0}{option not valid here}{no such option {0} (available options are: {1|join(, )}}}",
    "backolon.call.kw_splat.not_a_mapping":
        "{0|type} cannot be unpacked because it does not represent a mapping",
    "backolon.call.kw_splat.lazy_computed":
        "cannot unpack mapping into lazy keyword argument {0}",
    "backolon.call.bad_parameter":
        "invalid parameter: a destructuring pattern parameter cannot be a macro, block, ref, or rest parameter, and its leaves must be assignable targets",
    "backolon.block.not_a_mapping": "block requires a mapping argument",
    "backolon.trycatch.invalid_guard":
        "catch guard {0|type} is not an error class",
    "backolon.trycatch.resume_without_site":
        "{0|type} is not an error that can be resumed",
    "backolon.always.not_a_name":
        "always can only watch variable names, not {0|type}",
    "backolon.eval.unknown_cst_type": "unknown CST node type {0.type}",
    "backolon.eval.cst_type_not_runnable":
        "CST type {0.type} has no implementation",
    "backolon.eval.not_a_cst_node": "cannot run {0|type} as a CST node",
    "backolon.eval.async":
        "attempted an asynchronous operation in a synchronous context",
    "backolon.eval.yield_outside_generator":
        "yield outside a generator (wrap the fn in gen(...))",
    "backolon.generator.not_a_function":
        "gen() needs a function defined with fn, got {0|type}",
    "backolon.eval.not_iterable": "{0|type} is not iterable",
    "backolon.eval.no_this": "no this in scope for @",
    "backolon.eval.no_super": "no super in scope for ^",
    "backolon.eval.stale_control":
        "{0} called after its {1} has already finished",
    "backolon.eval.no_attribute": "{0|type} object has no attribute {1}",
    "backolon.eval.no_key": "{0|type} object has no key {1}",
    "backolon.eval.index_out_of_range": "{0|type} index {1} out of range",
    "backolon.throw.not_an_error":
        "errors must inherit from BaseBackolonError (got {0|type})",
    "backolon.macro.not_a_form":
        "macro() needs a quoted form, a template, or a macro parameter's form, got {0|type}",
    "backolon.del.not_a_reference": "can't delete {0|type}",
    "backolon.eval.not_exported":
        "module {0} declares {1} locally, but did not export it",
    "backolon.export.invalid":
        "export needs a variable, a [`name:] pattern, or a list of names, not {0|type}",
    "backolon.export.not_module_level": "cannot export {0} from an inner scope",
    "backolon.eval.bad_length":
        "{1|type} returned by {0|type}.__len__ can't be interpreted as a length",
    "backolon.eval.no_length": "{0|type} object has no length",
    "backolon.eval.not_a_boolean":
        "{1|type} returned by {0|type}.__bool__ can't be interpreted as a boolean",
    "backolon.eval.mixed_list_and_map": "mixed list and map items",
    "backolon.eval.quasiquote.too_many_unquotes":
        "too many unquotes for the enclosing quasiquotes",
    "backolon.eval.quasiquote.bad_splice":
        "unquote splicing needs a block or list to splice, got {0|type}",
    "backolon.eval.panic": "no idea: {0}",
    "backolon.eval.recursion_limit": "Too much recursion",
    "backolon.eval.step_limit": "evaluation step limit exceeded ({0} steps)",
    "backolon.syntax.unparsed": "syntax error",
    "backolon.syntax.fatal": "{0}",
    "backolon.eval.ellipsis_truthiness":
        "invalid interpretation of Ellipsis in a boolean context",
    "backolon.eval.not_implemented_truthiness":
        "invalid interpretation of NotImplemented in a boolean context",
    "backolon.eval.not_deletable": "a {0|type} reference cannot be deleted",
    "backolon.string.unknown_escape": "unknown escape {0}",
    "backolon.regex.invalid": "invalid regular expression /{0}/{1}: {2}",
    "backolon.import.main_cycle": "main module imported itself",
    "backolon.import.circular":
        "circular import from {0|map{.href}|join{ <- }}",
    "backolon.import.unresolvable": "could not resolve {0.href}",
    "backolon.import.not_found": "module {0.href} not found",
    "backolon.import.specifier_type":
        "an import specifier must be a string or a URL, not a {0|type}",
    "backolon.import.use_type": "use() expects a module, not a {0|type}",
    "backolon.import.frozen":
        "cannot call use() in a frozen (precompiled) module",
    "backolon.grammar.rule_exists": "grammar rule {0} is already defined",
    "backolon.grammar.not_an_entry":
        "expected a combinator or grammar entry, got {0|type}",
    "backolon.grammar.no_such_rule": "no grammar rule named {0}",
    "backolon.grammar.no_alternative": "no alternative in {0} matches {1}",
    "backolon.grammar.ambiguous_alternative":
        "more than one alternative in {0} matches {1}",
    "backolon.grammar.bad_reader_macro_name": "bad reader macro name {0}",
    "backolon.grammar.bad_regex":
        "regex() expects a regular expression, not a {0|type}",
    "backolon.grammar.last_alternative":
        "cannot remove the only alternative of {0}",
    "backolon.grammar.bad_rule": "bad \\rule\\{...\\}: {0}",
    "backolon.repr.not_a_string": "{0|type}.__repr__() must return a string",
    "backolon.class.not_callable":
        "construct class {0} with ::(), not by calling it (this isn't Python!)",
    "backolon.class.bad_new": "__new__ of class {0} must return an object",
    "backolon.class.no_init": "class {0} takes no constructor arguments",
    "backolon.class.bad_base": "{0|type} can't be inherited from",
    "backolon.class.bad_super":
        "super() needs no arguments inside a method, or (class, object)",
    "backolon.class.super_no_class": "{0|type} has no class for super()",
    "backolon.class.not_a_class":
        "issubclass/isinstance arguments must be classes",
    "backolon.class.no_getter": "property is not readable",
    "backolon.class.no_setter": "property is not writable",
    "backolon.class.no_deleter": "property is not deletable",
    "backolon.vars.no_vars": "{0|type} has no vars",
    "backolon.eval.bad_source": "eval() needs a string or form, not {0|type}",
});

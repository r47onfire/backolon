import type { NestedCatalog } from "@r47onfire/lyra";
import { CSTNode } from "@r47onfire/nebula";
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
    "backolon.syntax.unexpected_eof": [expected: string, node: CSTNode<any>];
    "backolon.syntax.trailing": [found: string, node: CSTNode<any>];
    "backolon.syntax.expected": [expected: string, node: CSTNode<any>];
    "backolon.syntax.fatal": [message: string, node: CSTNode<any>];
    "backolon.eval.ellipsis_truthiness": [];
    "backolon.eval.not_implemented_truthiness": [];
    "backolon.eval.not_deletable": [obj: any];
    "backolon.string.unknown_escape": [esc: any];
    "backolon.regex.invalid": [pattern: string, flags: string, reason: string];
    "backolon.import.main_cycle": [];
    "backolon.import.circular": [culprits: string[]];
    "backolon.import.unresolvable": [href: string];
    "backolon.import.not_found": [href: string];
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
    "backolon.types.cannot_convert": [obj: any, target: string];
    "backolon.types.bad_number": [text: string];
    "backolon.eval.bad_source": [source: any];
}

export type BackolonErrorMessageKey = keyof BackolonErrorArgs;

type BackolonKey = Extract<BackolonErrorMessageKey, `backolon.${string}`>;

/** The English message strings, nested by key category. */
export const english: NestedCatalog<BackolonKey> = {
    backolon: {
        variable: {
            nonexistent: "variable {0} not found",
            readonly: "{0} is a constant",
            unshadowable: "{0} is special and cannot be shadowed",
            invalid_assignment: "cannot assign to {0|type}",
            invalid_declaration: "cannot declare {0|type}",
            destructure_mismatch: "cannot destructure {0|type}",
        },
        operator: {
            binary: {
                incompatible_types:
                    "unsupported operation {0} for {1|type} and {2|type}",
            },
            divide_by_zero: "attempted division by zero",
            result_too_big: "result is too large to represent",
            unary: {
                wrong_type: "unsupported operation {0} on {1|type}",
            },
            compare: {
                wrong_type: "cannot compare {1|type} and {2|type}",
                unorderable: "{0|type} and {1|type} can't be ordered",
            },
        },
        call: {
            not_callable: "{0|type} is not callable",
            not_constructible: "{0|type} is not a constructor",
            implemented_by_self: "{0} cannot be its own call implementation",
            duplicate_argument: "duplicate keyword argument {0}",
            lazy_computed: "cannot unpack iterable into lazy parameter {0}",
            missing_argument: "missing value for required argument {0}",
            too_many_arguments: "too many arguments",
            unknown_keyword: "unknown keyword argument {0}",
            no_such_option:
                "{1.length|switch{0}{option not valid here}{no such option {0} (available options are: {1|join(, )}}}",
            kw_splat: {
                not_a_mapping:
                    "{0|type} cannot be unpacked because it does not represent a mapping",
                lazy_computed:
                    "cannot unpack mapping into lazy keyword argument {0}",
            },
            bad_parameter:
                "invalid parameter: a destructuring pattern parameter cannot be a macro, block, ref, or rest parameter, and its leaves must be assignable targets",
        },
        block: {
            not_a_mapping: "block requires a mapping argument",
        },
        trycatch: {
            invalid_guard: "catch guard {0|type} is not an error class",
            resume_without_site: "{0|type} is not an error that can be resumed",
        },
        always: {
            not_a_name: "always can only watch variable names, not {0|type}",
        },
        eval: {
            unknown_cst_type: "unknown CST node type {0.type}",
            cst_type_not_runnable: "CST type {0.type} has no implementation",
            not_a_cst_node: "cannot run {0|type} as a CST node",
            async: "attempted an asynchronous operation in a synchronous context",
            yield_outside_generator:
                "yield outside a generator (wrap the fn in gen(...))",
            not_iterable: "{0|type} is not iterable",
            no_this: "no this in scope for @",
            no_super: "no super in scope for ^",
            stale_control: "{0} called after its {1} has already finished",
            no_attribute: "{0|type} object has no attribute {1}",
            no_key: "{0|type} object has no key {1}",
            index_out_of_range: "{0|type} index {1} out of range",
            not_exported:
                "module {0} declares {1} locally, but did not export it",
            bad_length:
                "{1|type} returned by {0|type}.__len__ can't be interpreted as a length",
            no_length: "{0|type} object has no length",
            not_a_boolean:
                "{1|type} returned by {0|type}.__bool__ can't be interpreted as a boolean",
            mixed_list_and_map: "mixed list and map items",
            quasiquote: {
                too_many_unquotes:
                    "too many unquotes for the enclosing quasiquotes",
                bad_splice:
                    "unquote splicing needs a block or list to splice, got {0|type}",
            },
            panic: "no idea: {0}",
            recursion_limit: "Too much recursion",
            step_limit: "evaluation step limit exceeded ({0} steps)",
            ellipsis_truthiness:
                "invalid interpretation of Ellipsis in a boolean context",
            not_implemented_truthiness:
                "invalid interpretation of NotImplemented in a boolean context",
            not_deletable: "a {0|type} reference cannot be deleted",
            bad_source: "eval() needs a string or form, not {0|type}",
        },
        generator: {
            not_a_function:
                "gen() needs a function defined with fn, got {0|type}",
        },
        throw: {
            not_an_error:
                "errors must inherit from BaseBackolonError (got {0|type})",
        },
        macro: {
            not_a_form:
                "macro() needs a quoted form, a template, or a macro parameter's form, got {0|type}",
        },
        del: {
            not_a_reference: "can't delete {0|type}",
        },
        export: {
            invalid:
                "export needs a variable, a [`name:] pattern, or a list of names, not {0|type}",
            not_module_level: "cannot export {0} from an inner scope",
        },
        syntax: {
            unparsed: "syntax error",
            unexpected_eof: "unexpected end of input, expected {0}",
            trailing: "expected end of input, found {0}",
            expected: "syntax error, expected {0}",
            fatal: "{0}",
        },
        string: {
            unknown_escape: "unknown escape {0}",
        },
        regex: {
            invalid: "invalid regular expression /{0}/{1}: {2}",
        },
        import: {
            main_cycle: "main module imported itself",
            circular: "circular import from {0|join{ <- }}",
            unresolvable: "could not resolve {0}",
            not_found: "module {0} not found",
            specifier_type:
                "an import specifier must be a string or a URL, not a {0|type}",
            use_type: "use() expects a module, not a {0|type}",
            frozen: "cannot call use() in a frozen (precompiled) module",
        },
        grammar: {
            rule_exists: "grammar rule {0} is already defined",
            not_an_entry:
                "expected a combinator or grammar entry, got {0|type}",
            no_such_rule: "no grammar rule named {0}",
            no_alternative: "no alternative in {0} matches {1}",
            ambiguous_alternative:
                "more than one alternative in {0} matches {1}",
            bad_reader_macro_name: "bad reader macro name {0}",
            bad_regex: "regex() expects a regular expression, not a {0|type}",
            last_alternative: "cannot remove the only alternative of {0}",
            bad_rule: "bad \\rule\\{...\\}: {0}",
        },
        repr: {
            not_a_string: "{0|type}.__repr__() must return a string",
        },
        class: {
            not_callable:
                "construct class {0} with ::(), not by calling it (this isn't Python!)",
            bad_new: "__new__ of class {0} must return an object",
            no_init: "class {0} takes no constructor arguments",
            bad_base: "{0|type} can't be inherited from",
            bad_super:
                "super() needs no arguments inside a method, or (class, object)",
            super_no_class: "{0|type} has no class for super()",
            not_a_class: "issubclass/isinstance arguments must be classes",
            no_getter: "property is not readable",
            no_setter: "property is not writable",
            no_deleter: "property is not deletable",
        },
        vars: {
            no_vars: "{0|type} has no vars",
        },
        types: {
            cannot_convert: "cannot convert {0|type} to {1}",
            bad_number: 'cannot parse "{0}" as a number',
        },
    },
};

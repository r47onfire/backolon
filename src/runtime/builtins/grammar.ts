// TODO: this is a massive file and will only get longer. Is there any way to split it up???

import {
    adopt,
    alt,
    altFirst,
    ambient,
    bind,
    cut,
    defineGrammar,
    donate,
    if_,
    ignored,
    joined,
    kw,
    lit,
    lookahead,
    MixAction,
    no,
    nonempty,
    nothing,
    op,
    opDefs,
    opt,
    param,
    regex,
    rep,
    rule,
    sameline,
    seq,
    ssep,
    tag,
    try_,
    walkCombinator,
    yes,
} from "@r47onfire/nebula";
import { last } from "lib0/array";
import { type Stringable } from "../../obj/protocol";
import { TailCall } from "../../obj/wrapper";
import { objectValues } from "../../utils";
import { callValue } from "../call";
import {
    alwaysImpl,
    assignRevImpl,
    bitNotImpl,
    bodyExprsImpl,
    callImpl,
    cascadeImpl,
    collectionDestructure,
    collectionValue,
    comparisonImpl,
    constructImpl,
    decimalValue,
    derefImpl,
    doImpl,
    filterPipeImpl,
    fnImpl,
    forImpl,
    haystackHasNeedleImpl,
    hexEscape,
    ifImpl,
    indexingValue,
    integerValue,
    invertedPredicateImpl,
    knownEscape,
    leafText,
    lengthImpl,
    letBlockImpl,
    letLoopImpl,
    makeAugmentedAssignment,
    makeBinaryMethod,
    makeDestructureFunc,
    makeFormFunc,
    makeLogicalMethod,
    mapPipeImpl,
    nameDestructure,
    nameValue,
    needleInHaystackImpl,
    negateImpl,
    normalPipeImpl,
    normalPredicateImpl,
    notImpl,
    numberValue,
    optionImpl,
    posImpl,
    quasiquoteImpl,
    quoteImpl,
    reducePipeImpl,
    refImpl,
    richCollectionImpl,
    simpleLetImpl,
    stringValue,
    ternaryImpl,
    thisImpl,
    trycatchImpl,
    unquoteImpl,
    unquoteSplicingImpl,
    valueImpl,
    whileImpl,
    withImpl,
} from "./grammar_handlers";
import { BackolonGrammarHooks } from "./hooks";

// TODO: add rocket operator => - what precedence? what does it even do?
// TODO: tweak strong blocks to allow do and begin blocks to be passed to a parameter to an implicit call

/**
 * The Backolon grammar.
 *
 * The expression rules form a precedence chain from loosest to tightest:
 *
 * - `expr`
 * - `cascade`
 * - `pipe`
 * - `implicit_call`
 * - `assign_rev`
 * - `assignment`
 * - `ternary`
 * - `logical`
 * - `comparison`
 * - `predicate`
 * - `containment`
 * - `bitwise`
 * - `bitshift`
 * - `sum`
 * - `term`
 * - `factor`
 * - `indexing`
 * - `primary`
 *
 * Binary levels are written left-recursively (the parser grows the recursion),
 * and after matching an operator each level first checks a negative lookahead
 * on `assign_op` -- so `a += b` is not misread as a binary `+` followed by a
 * prefix `=` assignment -- and then cuts to commit the level.
 */
export const backolonGrammar = defineGrammar<BackolonGrammarHooks>({
    blank: { def: ignored(rep(false, alt(regex(/\s*/), rule("comment")))) },
    blank_required: { def: nonempty(rule("blank")) },
    blank_sameline: { def: sameline(rule("blank_required")) },
    comment: {
        def: tag("comment", alt(rule("block_comment"), rule("line_comment"))),
    },
    block_comment: {
        def: seq(
            lit("##[["),
            rep(
                false,
                alt(
                    rule("block_comment"),
                    seq(lookahead(false, lit("##]]")), regex(/((?!##).)+|./s)),
                ),
            ),
            lit("##]]"),
        ),
    },
    line_comment: { def: regex(/##(?!\[\[)[^\n]*(\n|$)/) },
    expr_sep: {
        def: ignored(rep(true, alt(rule("semi"), rule("nl"), rule("comment")))),
    },
    semi: { def: op("punctuation", ";") },
    nl: { def: lit("\n") },
    comma: { def: op("punctuation", ",") },
    exprs: {
        def: seq(
            rep(
                false,
                seq(
                    opt(rule("expr_sep")),
                    opt(rule("blank")),
                    ignored(ambient("guard", nothing())),
                    rule("expr"),
                ),
            ),
            opt(rule("expr_sep")),
        ),
        run: makeFormFunc(function* (ctx, node) {
            const children = node.children!;
            for (let i = 0; i + 1 < children.length; i++)
                // only the last form's value is the sequence's value, so
                // only it is forwarded; the rest are evaluated for effect
                yield* ctx.task.eval(children[i]!, ctx, []);
            return children.length > 0
                ? new TailCall(last(children), ctx.env)
                : null;
        }),
    },
    expr: {
        def: altFirst(rule("block_expr"), rule("simple_expr")),
    },

    // block_expr: let, if, while, foreach, trycatch, with, fn
    block_expr: {
        def: alt(
            rule("strong_block"),
            rule("let"),
            rule("if"),
            rule("while"),
            rule("for"),
            rule("trycatch"),
            rule("with"),
            rule("fn"),
            rule("always"),
        ),
    },
    strong_block: { def: alt(rule("do")) },
    let: {
        def: ssep(
            rule("blank"),
            kw("keyword", "let"),
            alt(rule("let_loop_block"), rule("let_block"), rule("simple_let")),
        ),
        run: makeFormFunc(function* (ctx, node) {
            return new TailCall(node.children[0]!, ctx.env);
        }),
    },
    // add a blank node before to prevent the single rule wrapped from being elided
    simple_let: {
        def: seq(ignored(nothing()), rule("let_header")),
        run: makeFormFunc(simpleLetImpl),
    },
    let_header: {
        def: bind(
            "guard",
            true,
            lookahead(false, kw("keyword", "in")),
            rule("let_bindings"),
        ),
    },
    let_bindings: {
        def: joined(
            ignored(
                seq(
                    opt(rule("blank_sameline")),
                    rule("comma"),
                    opt(rule("blank_sameline")),
                ),
            ),
            seq(
                ignored(ambient("guard", nothing())),
                lookahead(false, rule("strong_block")),
                rule("let_binding"),
            ),
            false,
            false,
        ),
    },
    let_binding: {
        def: rule(
            "binary_op",
            rule("name"),
            donate(rule("let_assign_op")),
            altFirst(
                rule("name"),
                // a destructuring pattern: any expression that cannot
                // start with a name.
                // One level up from assignment so it can't inadvertently
                // steal the = away from let.
                rule("ternary"),
            ),
            rule("expr"),
            nothing(),
        ),
    },
    let_assign_op: { def: alt(rule("normal_assign")) },
    let_block: {
        def: ssep(
            rule("blank"),
            rule("let_header"),
            seq(
                kw("keyword", "in"),
                // no sep here!
                rule("body_exprs", kw("keyword", "end"), yes()),
            ),
        ),
        run: makeFormFunc(letBlockImpl),
    },
    let_loop_block: {
        def: ssep(
            rule("blank"),
            op("punctuation", "("),
            rule("name"),
            op("punctuation", ")"),
            rule("let_block"),
        ),
        run: makeFormFunc(letLoopImpl),
    },
    if: {
        def: ssep(
            rule("blank"),
            kw("keyword", "if"),
            seq(
                bind(
                    "guard",
                    true,
                    lookahead(false, kw("keyword", "then")),
                    rule("expr"),
                ),
                opt(rule("blank")),
                ignored(opt(kw("keyword", "then"))),
                altFirst(rule("if_else"), rule("if_no_else")),
            ),
        ),
        run: makeFormFunc(ifImpl),
    },
    if_else: {
        def: seq(
            rule("body_exprs", kw("keyword", "else", "end"), no()),
            rule("blank"),
            kw("keyword", "else"),
            rule("body_exprs", kw("keyword", "end"), yes()),
        ),
    },
    if_no_else: {
        def: seq(
            rule("body_exprs", kw("keyword", "else", "end"), no()),
            ignored(opt(seq(rule("blank"), kw("keyword", "end")))),
        ),
    },
    while: {
        def: ssep(
            rule("blank"),
            kw("keyword", "while"),
            seq(
                rule("blank"),
                rule("expr"),
                rule("body_exprs", kw("keyword", "end"), yes()),
            ),
        ),
        run: makeFormFunc(whileImpl),
    },
    for: {
        def: ssep(
            rule("blank"),
            kw("keyword", "for"),
            seq(
                rule("blank"),
                rule("assignment"),
                rule("body_exprs", kw("keyword", "end"), yes()),
            ),
        ),
        run: makeFormFunc(forImpl),
    },
    trycatch: {
        def: ssep(
            rule("blank"),
            kw("keyword", "try"),
            seq(
                rule("trycatch_guarded"),
                cut(),
                rep(false, rule("trycatch_handler")),
                opt(rule("trycatch_else")),
                opt(rule("trycatch_finally")),
                ignored(opt(seq(rule("blank"), kw("keyword", "end")))),
            ),
        ),
        run: makeFormFunc(trycatchImpl),
    },
    trycatch_guarded: {
        def: rule(
            "body_exprs",
            kw("keyword", "catch", "finally", "else", "end"),
            no(),
        ),
    },
    trycatch_handler: {
        def: seq(
            rule("blank"),
            kw("keyword", "catch"),
            rule("blank"),
            bind(
                "guard",
                true,
                lookahead(
                    false,
                    kw("keyword", "catch", "finally", "else", "end"),
                ),
                rule("expr"),
            ),
            rule(
                "body_exprs",
                kw("keyword", "catch", "finally", "else", "end"),
                no(),
            ),
        ),
    },
    trycatch_else: {
        def: seq(
            rule("blank"),
            kw("keyword", "else"),
            rule("body_exprs", kw("keyword", "finally", "end"), no()),
        ),
    },
    trycatch_finally: {
        def: seq(
            rule("blank"),
            kw("keyword", "finally"),
            rule("body_exprs", kw("keyword", "end"), no()),
        ),
    },
    with: {
        def: ssep(
            rule("blank"),
            kw("keyword", "with"),
            seq(rule("expr"), rule("body_exprs", kw("keyword", "end"), yes())),
        ),
        run: makeFormFunc(withImpl),
    },
    fn: {
        def: ssep(
            rule("blank"),
            kw("keyword", "fn"),
            op("punctuation", "("),
            cut(),
            rule("explicit_args"),
            seq(
                op("punctuation", ")"),
                rule("body_exprs", kw("keyword", "end"), yes()),
            ),
        ),
        run: makeFormFunc(fnImpl),
    },
    always: {
        def: ssep(
            rule("blank"),
            kw("keyword", "always"),
            seq(
                cut(),
                ignored(tag("keyword", lit("@"))),
                cut(),
                rule("par_exp"),
                rule("body_exprs", kw("keyword", "end"), yes()),
            ),
        ),
        run: makeFormFunc(alwaysImpl),
    },
    do: {
        def: ssep(
            rule("blank"),
            kw("keyword", "do", "begin"),
            rule("body_exprs", kw("keyword", "end"), yes()),
        ),
        run: makeFormFunc(doImpl),
    },
    body_exprs: {
        params: ["end", "consume"],
        def: bind(
            "guard",
            false,
            lookahead(false, param("end")),
            seq(
                altFirst(
                    seq(
                        rule("blank_sameline"),
                        ignored(ambient("guard", nothing())),
                        rule("expr"),
                        // A `;` with another statement after it on the
                        // same line continues the body
                        ignored(
                            lookahead(
                                false,
                                seq(
                                    opt(rule("blank_sameline")),
                                    rule("semi"),
                                    opt(rule("blank_sameline")),
                                    rule("expr"),
                                ),
                            ),
                        ),
                    ),
                    seq(rule("exprs")),
                ),
                ignored(
                    if_(
                        param("consume"),
                        opt(seq(rule("blank"), param("end"))),
                        nothing(),
                    ),
                ),
            ),
        ),
        run: makeFormFunc(bodyExprsImpl),
    },
    simple_expr: { def: rule("cascade", rule("pipe")) },
    binary_op: {
        params: ["nomatch", "op", "lhs", "rhs", "guard"],
        def: alt(
            adopt(
                ssep(
                    rule("blank"),
                    param("lhs"),
                    param("op"),
                    ignored(param("guard")),
                    cut(),
                    param("rhs"),
                ),
            ),
            param("nomatch"),
        ),
    },

    // chain-associative: [cascade, receiver, op, section, op, section, ...],
    // so an evaluator can walk the sections left to right instead of unwinding
    // right-nested binary nodes. within the sections, an assignment's
    // right side may not itself be a cascade (Dart's
    // expressionWithoutCascade) so a later .. link stays a section of
    // this cascade instead of being swallowed into the assigned value;
    // the fence bind therefore wraps each section. the receiver on the
    // left is outside the bind, so x = a..b still assigns the whole
    // cascade
    cascade: {
        params: ["operand"],
        def: alt(
            seq(
                param("operand"),
                seq(
                    opt(rule("blank")),
                    rule("cascade_op"),
                    opt(rule("blank")),
                    ignored(lookahead(true, rule("member"))),
                    cut(),
                    bind(
                        "assign_rhs",
                        false,
                        altFirst(rule("block_expr"), rule("pipe")),
                        param("operand"),
                    ),
                ),
                rep(
                    false,
                    seq(
                        opt(rule("blank")),
                        rule("cascade_op"),
                        opt(rule("blank")),
                        ignored(lookahead(true, rule("member"))),
                        cut(),
                        bind(
                            "assign_rhs",
                            false,
                            altFirst(rule("block_expr"), rule("pipe")),
                            param("operand"),
                        ),
                    ),
                ),
            ),
            param("operand"),
        ),
        run: makeFormFunc(cascadeImpl),
    },
    cascade_op: { def: alt(rule("up_dot_null"), rule("up_dot")) },
    up_dot: { def: op("operator", "..") },
    up_dot_null: {
        def: op("operator", "?.."),
    },

    // left associative
    pipe: {
        def: rule(
            "binary_op",
            rule("implicit_call"),
            donate(rule("pipe_op")),
            rule("pipe"),
            rule("implicit_call"),
            nothing(),
        ),
    },
    pipe_op: {
        def: alt(
            rule("normal_pipe"),
            rule("filter_pipe"),
            rule("map_pipe"),
            rule("reduce_pipe"),
        ),
    },
    normal_pipe: {
        def: op("operator", "|>"),
        run: makeFormFunc(normalPipeImpl),
    },
    filter_pipe: {
        def: op("operator", "|?>"),
        run: makeFormFunc(filterPipeImpl),
    },
    map_pipe: { def: op("operator", "|*>"), run: makeFormFunc(mapPipeImpl) },
    reduce_pipe: {
        def: seq(
            op("operator", "|+>"),
            cut(),
            op("punctuation", "["),
            bind("guard", false, nothing(), rule("exprs")),
            op("punctuation", "]"),
        ),
        run: makeFormFunc(reducePipeImpl),
    },

    // implicit_call/implicit_args and explicit_call/explicit_args
    // delegate here so their CST nodes just say "call" and "args"
    call: {
        params: ["form"],
        def: param("form"),
        run: makeFormFunc(callImpl),
    },
    // the maybe-call form (`callee?.(args)`) shares the call
    // implementation; its node type is how the implementation knows the
    // callee may be null and the call then does not happen
    maybe_call: {
        params: ["form"],
        def: param("form"),
        run: makeFormFunc(callImpl),
    },
    // the construct-call form (`callee::(args)`): like a call, but it
    // constructs an instance of the callee instead of invoking it
    construct: {
        params: ["form"],
        def: param("form"),
        run: makeFormFunc(constructImpl),
    },
    args: {
        params: ["form"],
        def: param("form"),
    },

    // right associative
    // implicit call is speculative since it's implicit, so if the arguments can't be parsed for any reason, give up and try assign_rev
    implicit_call: {
        def: rule(
            "call",
            alt(
                ssep(
                    rule("blank_sameline"),
                    rule("assign_rev"),
                    try_(nonempty(rule("implicit_args"))),
                ),
                rule("assign_rev"),
            ),
        ),
    },
    implicit_args: {
        params: ["first", "rest"],
        def: rule(
            "args",
            seq(
                // can't use joined() here since the first and second are different + there are lookahead assertions!
                ignored(ambient("guard", nothing())),
                lookahead(false, rule("strong_block")),
                param(
                    "first",
                    altFirst(
                        rule("block_expr"),
                        rule("kw_arg"),
                        rule("splat_arg"),
                        rule("cascade", rule("implicit_call")),
                    ),
                ),
                rep(
                    false,
                    seq(
                        ignored(
                            seq(
                                opt(rule("blank_sameline")),
                                rule("comma"),
                                opt(rule("blank_sameline")),
                            ),
                        ),
                        lookahead(false, rule("strong_block")),
                        ignored(ambient("guard", nothing())),
                        param(
                            "rest",
                            altFirst(
                                rule("block_expr"),
                                rule("kw_arg"),
                                rule("splat_arg"),
                                rule("cascade", rule("implicit_call")),
                                rule("empty_arg"),
                            ),
                        ),
                    ),
                ),
            ),
        ),
    },
    empty_arg: {
        def: seq(nothing(), lookahead(true, rule("comma"))), // only between commas
    },

    // only valid as a direct argument to a call or collection
    kw_arg: {
        def: adopt(
            ssep(
                rule("blank"),
                alt(
                    rule("member"),
                    rule("quote_prefix"),
                    rule("member_prefix"),
                ),
                donate(rule("kw_arg_op")),
                rule("expr"),
            ),
        ),
    },
    kw_arg_op: { def: alt(rule("kw")) },
    kw: {
        def: op("operator", ":"),
    },
    // only valid as a direct argument to a call or collection
    splat_arg: {
        def: adopt(
            ssep(
                rule("blank"),
                donate(alt(rule("splat"), rule("splat_kw"))),
                cut(),
                rule("factor"),
            ),
        ),
    },
    splat: { def: op("operator", "...") },
    splat_kw: { def: op("operator", "...:") },

    // left associative
    assign_rev: {
        def: rule(
            "binary_op",
            rule("assignment"),
            donate(rule("assign_rev_op")),
            rule("assign_rev"),
            rule("assignment"),
            nothing(),
        ),
    },
    assign_rev_op: { def: alt(rule("arrow")) },
    arrow: {
        def: op("operator", "->"),
        run: makeFormFunc(assignRevImpl),
    },

    // strongly right associative
    assignment: {
        def: rule(
            "binary_op",
            rule("ternary"),
            donate(rule("assign_op")),
            rule("ternary"),
            ambient("assign_rhs", rule("expr")),
            nothing(),
        ),
    },
    assign_op: {
        def: alt(
            rule("old_assign"),
            rule("logical_and_assign"),
            rule("logical_or_assign"),
            rule("bitwise_and_assign"),
            rule("bitwise_or_assign"),
            rule("bitwise_xor_assign"),
            rule("shift_left_assign"),
            rule("shift_right_assign"),
            rule("add_assign"),
            rule("sub_assign"),
            rule("mul_assign"),
            rule("div_assign"),
            rule("mod_assign"),
            rule("format_assign"),
            rule("pow_assign"),
            rule("normal_assign"),
        ),
    },
    old_assign: {
        def: op("operator", "<-"),
        run: makeAugmentedAssignment("="),
    },
    normal_assign: {
        def: op("operator", "="),
        run: makeAugmentedAssignment("="),
    },
    // an augmented assignment is a base operator followed by =; each one
    // gets its own rule named after the whole operator (add_assign for +=)
    // so that binary_op's name adoption keeps which operation it is,
    // instead of adopting a bare aug_assign and dropping the base operator.
    // the base operator is ignored inside its own rule, since the rule's
    // name already says which operation it is
    logical_and_assign: {
        def: seq(ignored(rule("logical_and")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("&&"),
    },
    logical_or_assign: {
        def: seq(ignored(rule("logical_or")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("||"),
    },
    bitwise_and_assign: {
        def: seq(ignored(rule("bitwise_and")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("and"),
    },
    bitwise_or_assign: {
        def: seq(ignored(rule("bitwise_or")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("or"),
    },
    bitwise_xor_assign: {
        def: seq(ignored(rule("bitwise_xor")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("xor"),
    },
    shift_left_assign: {
        def: seq(ignored(rule("shift_left")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("shl"),
    },
    shift_right_assign: {
        def: seq(ignored(rule("shift_right")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("shr"),
    },
    add_assign: {
        def: seq(ignored(rule("add")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("add"),
    },
    sub_assign: {
        def: seq(ignored(rule("sub")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("sub"),
    },
    mul_assign: {
        def: seq(ignored(rule("mul")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("mul"),
    },
    div_assign: {
        def: seq(ignored(rule("div")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("div"),
    },
    mod_assign: {
        def: seq(ignored(rule("mod")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("mod"),
    },
    format_assign: {
        def: seq(ignored(rule("format")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("format"),
    },
    pow_assign: {
        def: seq(ignored(rule("pow")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("pow"),
    },

    // right associative
    ternary: {
        def: alt(
            ssep(
                rule("blank"),
                rule("logical"),
                op("operator", "?"),
                cut(),
                rule("assignment"),
                cut(),
                op("operator", ":"),
                rule("ternary"),
            ),
            rule("logical"),
        ),
        run: makeFormFunc(ternaryImpl),
    },

    // left associative
    logical: {
        def: rule(
            "binary_op",
            rule("comparison"),
            donate(rule("logical_op")),
            rule("logical"),
            rule("comparison"),
            lookahead(false, rule("assign_op")),
        ),
    },
    logical_op: { def: alt(rule("logical_and"), rule("logical_or")) },
    logical_and: {
        def: alt(op("operator", "&&"), kw("operator", "and")),
        run: makeLogicalMethod(true),
    },
    logical_or: {
        def: alt(op("operator", "||"), kw("operator", "or")),
        run: makeLogicalMethod(false),
    },

    // chain associative
    comparison: {
        def: alt(
            joined(
                seq(
                    opt(rule("blank")),
                    rule("comparison_op"),
                    opt(rule("blank")),
                ),
                rule("predicate"),
                true,
                false,
            ),
            rule("predicate"),
        ),
        run: makeFormFunc(comparisonImpl),
    },
    comparison_op: {
        def: alt(
            rule("equal"),
            rule("not_equal"),
            rule("lte"),
            rule("gte"),
            rule("less"),
            rule("greater"),
        ),
    },
    equal: { def: op("operator", "==") },
    not_equal: { def: op("operator", "!=") },
    lte: { def: op("operator", "<=") },
    gte: { def: op("operator", ">=") },
    less: { def: op("operator", "<") },
    greater: {
        def: op("operator", ">"),
    },

    // left associative: x is P is a flipped call, P(x) -- the right
    // side is just a postfix, so the predicate is a callable chain and
    // nothing else can be swallowed into it
    predicate: {
        def: rule(
            "binary_op",
            rule("containment"),
            donate(rule("predicate_op")),
            rule("predicate"),
            rule("postfix"),
            lookahead(false, rule("assign_op")),
        ),
    },
    predicate_op: {
        def: alt(rule("normal_predicate"), rule("inverted_predicate")),
    },
    normal_predicate: {
        def: kw("operator", "is"),
        run: makeFormFunc(normalPredicateImpl),
    },
    inverted_predicate: {
        def: ssep(rule("blank"), kw("operator", "is"), kw("operator", "not")),
        run: makeFormFunc(invertedPredicateImpl),
    },

    // non associative
    containment: {
        def: rule(
            "binary_op",
            rule("bitwise"),
            donate(rule("containment_op")),
            rule("bitwise"),
            rule("bitwise"),
            nothing(),
        ),
    },
    containment_op: {
        def: alt(rule("needle_in_haystack"), rule("haystack_has_needle")),
    },
    needle_in_haystack: {
        def: alt(
            op("operator", "<:"),
            seq(ignored(ambient("guard", nothing())), kw("operator", "in")),
        ),
        run: makeFormFunc(needleInHaystackImpl),
    },
    haystack_has_needle: {
        def: alt(op("operator", ":>"), kw("operator", "has")),
        run: makeFormFunc(haystackHasNeedleImpl),
    },

    // left associative
    bitwise: {
        def: rule(
            "binary_op",
            rule("bitshift"),
            donate(rule("bitwise_op")),
            rule("bitwise"),
            rule("bitshift"),
            lookahead(false, rule("assign_op")),
        ),
    },
    bitwise_op: {
        def: alt(rule("bitwise_and"), rule("bitwise_or"), rule("bitwise_xor")),
    },
    bitwise_and: {
        def: op("operator", "&"),
        run: makeBinaryMethod("and"),
    },
    bitwise_or: {
        def: op("operator", "|"),
        run: makeBinaryMethod("or"),
    },
    bitwise_xor: {
        def: op("operator", "^"),
        run: makeBinaryMethod("xor"),
    },

    // left associative
    bitshift: {
        def: rule(
            "binary_op",
            rule("sum"),
            donate(rule("bitshift_op")),
            rule("bitshift"),
            rule("sum"),
            lookahead(false, rule("assign_op")),
        ),
    },
    bitshift_op: { def: alt(rule("shift_left"), rule("shift_right")) },
    shift_left: {
        def: op("operator", "<<"),
        run: makeBinaryMethod("shl"),
    },
    shift_right: {
        def: op("operator", ">>"),
        run: makeBinaryMethod("shr"),
    },

    // left associative
    sum: {
        def: rule(
            "binary_op",
            rule("term"),
            donate(rule("sum_op")),
            rule("sum"),
            rule("term"),
            lookahead(false, rule("assign_op")),
        ),
    },
    sum_op: { def: alt(rule("add"), rule("sub")) },
    add: { def: op("operator", "+"), run: makeBinaryMethod("add") },
    sub: {
        def: op("operator", "-"),
        run: makeBinaryMethod("sub"),
    },

    // left associative
    term: {
        def: rule(
            "binary_op",
            rule("factor"),
            donate(rule("term_op")),
            rule("term"),
            rule("factor"),
            lookahead(false, rule("assign_op")),
        ),
    },
    term_op: {
        def: alt(
            rule("mul"),
            rule("div"),
            rule("mod"),
            rule("format"),
            rule("matmul"),
        ),
    },
    mul: { def: op("operator", "*"), run: makeBinaryMethod("mul") },
    div: { def: op("operator", "/"), run: makeBinaryMethod("div") },
    mod: {
        def: op("operator", "%"),
        run: makeBinaryMethod("mod"),
    },
    format: { def: op("operator", "%%"), run: makeBinaryMethod("format") },
    matmul: { def: op("operator", "@"), run: makeBinaryMethod("matmul") },

    // right associative
    factor: {
        def: rule(
            "binary_op",
            rule("postfix"),
            donate(rule("factor_op")),
            rule("postfix"),
            rule("factor"),
            lookahead(false, rule("assign_op")),
        ),
    },
    factor_op: { def: alt(rule("pow")) },
    pow: {
        def: op("operator", "**"),
        run: makeBinaryMethod("pow"),
    },

    // postfix: a call binds to a whole indexing chain, so calls and
    // indexing are one left-associative level entered through here
    postfix: {
        def: altFirst(
            rule("explicit_call"),
            rule("null_call"),
            rule("construct_call"),
            rule("indexing"),
        ),
    },
    explicit_call: {
        def: rule("call_ish", rule("call", nothing())),
    },
    null_call: {
        // (seq to keep null_dot from causing the output node from being called null_dot instead of maybe_call)
        def: rule("call_ish", rule("maybe_call", seq(rule("null_dot")))),
    },
    construct_call: {
        def: rule("call_ish", rule("construct", op("punctuation", "::"))),
    },
    call_ish: {
        params: ["sep"],
        def: adopt(
            ssep(
                rule("blank"),
                rule("postfix"),
                donate(param("sep")),
                op("punctuation", "("),
                cut(),
                rule("explicit_args"),
                op("punctuation", ")"),
            ),
        ),
    },
    explicit_args: {
        def: rule(
            "args",
            alt(
                bind(
                    "guard",
                    false,
                    nothing(),
                    joined(
                        ignored(rule("ws_comma")),
                        altFirst(
                            rule("kw_arg"),
                            rule("splat_arg"),
                            rule("expr"),
                            rule("empty_arg"),
                        ),
                        false,
                        true,
                    ),
                ),
                seq(), // empty args
            ),
        ),
    },

    // chain-associative: a whole run of indexing is one flat node,
    // [indexing, base, op, member, op, member, ...], so an evaluator can
    // walk the links left to right (with ?. short-circuiting) instead of
    // unwinding left-nested binary nodes. the base is a whole postfix, so
    // a call in the middle (a.b(1).c) interrupts the chain: the call's
    // callee is the chain so far, and the remaining links form a new
    // chain based on that call. with no link at all, indexing is just a
    // primary
    indexing: {
        def: alt(
            seq(
                rule("postfix"),
                // one `.member` / `?.member` step of the chain. A
                // computed key (a parenthesized form) may only follow
                // a plain dot: after a null dot, a parenthesized form
                // is a maybe-call's argument list instead (`a?.(args)`
                // calls a), so the chain stops there and the postfix
                // rules get to claim it.
                // TODO: dedupe this.
                alt(
                    seq(
                        opt(rule("blank")),
                        rule("dot"),
                        opt(rule("blank")),
                        cut(),
                        rule("member"),
                    ),
                    seq(
                        opt(rule("blank")),
                        rule("null_dot"),
                        opt(rule("blank")),
                        cut(),
                        rule("static_member"),
                    ),
                ),
                rep(
                    false,
                    alt(
                        seq(
                            opt(rule("blank")),
                            rule("dot"),
                            opt(rule("blank")),
                            cut(),
                            rule("member"),
                        ),
                        seq(
                            opt(rule("blank")),
                            rule("null_dot"),
                            opt(rule("blank")),
                            cut(),
                            rule("static_member"),
                        ),
                    ),
                ),
            ),
            rule("primary"),
        ),
        run: makeFormFunc(indexingValue),
    },
    dot: { def: op("operator", ".") },
    null_dot: {
        def: op("operator", "?."),
    },

    // what may follow a dot: a static key, an index, or a computed key
    member: {
        def: alt(rule("static_member"), rule("par_exp")),
    },

    // what may follow a null dot: a static key or an index only
    static_member: {
        def: alt(rule("name"), rule("int")),
    },

    // primary: unary operators or atom
    primary: {
        def: alt(rule("unary"), rule("atom")),
    },

    // these are all prefix unary
    unary: { def: alt(rule("member_prefix"), rule("func_prefix")) },
    func_prefix: {
        def: adopt(
            ssep(
                rule("blank"),
                donate(rule("func_prefix_op")),
                cut(),
                rule("factor"),
            ),
        ),
    },
    member_prefix: {
        def: adopt(
            ssep(
                rule("blank"),
                donate(rule("member_prefix_op")),
                cut(),
                rule("member"),
            ),
        ),
    },
    quote_prefix: {
        def: adopt(
            ssep(rule("blank"), donate(rule("quote")), cut(), rule("member")),
        ),
    },
    func_prefix_op: {
        def: alt(
            rule("length"),
            rule("rich_collection"),
            rule("negate"),
            rule("abs"),
            rule("not"),
            rule("bit_not"),
            rule("quote"),
            rule("unquote"),
            rule("unquote_splicing"),
            rule("this"),
            rule("block"),
            rule("ref"),
            rule("deref"),
        ),
    },
    length: { def: op("operator", "#"), run: makeFormFunc(lengthImpl) },
    rich_collection: {
        def: op("operator", "%"),
        run: makeFormFunc(richCollectionImpl),
    },
    negate: { def: op("operator", "-"), run: makeFormFunc(negateImpl) },
    abs: { def: op("operator", "+"), run: makeFormFunc(posImpl) },
    not: { def: op("operator", "!"), run: makeFormFunc(notImpl) },
    bit_not: { def: op("operator", "~"), run: makeFormFunc(bitNotImpl) },
    quote: { def: op("operator", "`"), run: makeFormFunc(quoteImpl) },
    unquote: { def: op("operator", "$"), run: makeFormFunc(unquoteImpl) },
    unquote_splicing: {
        def: op("operator", "$."),
        run: makeFormFunc(unquoteSplicingImpl),
    },
    // never produced by parsing: the synthetic form an unquote's value is
    // embedded as, built by the template rewrite
    value: { def: nothing(), run: makeFormFunc(valueImpl) },
    this: { def: op("operator", "@"), run: makeFormFunc(thisImpl) },
    block: { def: op("operator", "^") },
    ref: { def: op("operator", "&"), run: makeFormFunc(refImpl) },
    deref: { def: op("operator", "*"), run: makeFormFunc(derefImpl) },

    member_prefix_op: {
        def: alt(rule("sym"), rule("unique_sym"), rule("option")),
    },
    sym: { def: op("operator", ":") },
    unique_sym: { def: op("operator", "::") },
    option: {
        def: seq(op("operator", "."), lookahead(false, rule("number"))), // check to fix ".5" from parsing as an option
        run: makeFormFunc(optionImpl),
    },

    // atoms: number, string, regex, boolean, null, collection literal, quasiquote, parenthesized expression, name
    atom: {
        def: alt(
            rule("number"),
            rule("string"),
            rule("regex"),
            rule("boolean"),
            rule("collection"),
            rule("quasiquote"),
            rule("par_exp"),
            rule("name"),
            rule("strong_block"),
        ),
    },
    number: {
        def: alt(rule("int"), rule("float")),
    },
    int: {
        def: tag("number", alt(rule("hex"), rule("bin"), rule("dec"))),
        run: makeFormFunc(numberValue),
        literal: true,
    },
    float: {
        def: tag("number", alt(rule("exp"))),
        run: makeFormFunc(numberValue),
        literal: true,
    },
    hex: {
        literal: true,
        def: seq(ignored(lit("0x")), cut(), regex(/[a-f0-9]+/i)),
        pure: true,
        run: makeFormFunc(function* (ctx, node) {
            return integerValue(leafText(node), 16);
        }),
    },
    bin: {
        literal: true,
        def: seq(ignored(lit("0b")), cut(), regex(/[01]+/i)),
        pure: true,
        run: makeFormFunc(function* (ctx, node) {
            return integerValue(leafText(node), 2);
        }),
    },
    dec: {
        literal: true,
        def: regex(/(?!0\d)\d+/),
        pure: true,
        run: makeFormFunc(function* (ctx, node) {
            return integerValue(leafText(node), 10);
        }),
    },
    exp: {
        literal: true,
        def: regex(/((?!0\d)\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?/i),
        pure: true,
        run: makeFormFunc(function* (ctx, node) {
            return decimalValue(leafText(node));
        }),
    },
    string: { def: alt(rule("r_string"), rule("i_string")) },
    r_string: {
        def: seq(
            ignored(tag("string", lit("'"))),
            cut(),
            rep(false, rule("r_part")),
            ignored(tag("string", lit("'"))),
        ),
        run: makeFormFunc(stringValue),
        literal: true,
    },
    r_part: { def: alt(rule("r_escape"), rule("r_body")) },
    r_escape: {
        literal: true,
        def: tag("escape", regex(/\\./)),
        pure: true,
        run: makeFormFunc(function* (ctx, node) {
            return leafText(node).slice(1);
        }),
    },
    r_body: {
        literal: true,
        def: tag("string", regex(/[^'\\]+/)),
        pure: true,
        run: makeFormFunc(function* (ctx, node) {
            return leafText(node);
        }),
    },
    i_string: {
        def: seq(
            ignored(tag("string", lit('"'))),
            cut(),
            rep(
                false,
                alt(
                    tag(
                        "escape",
                        seq(
                            ignored(regex(/\\(?!\()/)),
                            cut(),
                            rule("i_escape"),
                        ),
                    ),
                    rule("i_interpolation"),
                    rule("i_body"),
                ),
            ),
            ignored(tag("string", lit('"'))),
        ),
        run: makeFormFunc(stringValue),
        literal: true,
    },
    i_escape: {
        literal: true,
        def: alt(
            rule("i_known_escape"),
            rule("i_x_escape"),
            rule("i_u_escape"),
        ),
    },
    i_known_escape: {
        literal: true,
        def: regex(/./),
        pure: true,
        run: knownEscape,
    },
    i_x_escape: {
        literal: true,
        def: seq(ignored(lit("x")), cut(), regex(/[0-9a-f]{2}/)),
        pure: true,
        run: hexEscape,
    },
    i_u_escape: {
        literal: true,
        def: seq(
            ignored(regex(/u/i)),
            alt(
                seq(
                    lookahead(true, regex(/[0-9a-f]/)),
                    cut(),
                    regex(/[0-9a-f]{4}/i),
                ),
                seq(
                    ignored(lit("{")),
                    cut(),
                    regex(/[0-9a-f]+/i),
                    ignored(lit("}")),
                ),
            ),
        ),
        pure: true,
        run: hexEscape,
    },
    i_interpolation: {
        def: seq(
            ignored(tag("escape", lit("\\("))),
            cut(),
            bind("guard", false, nothing(), rule("exprs")),
            ignored(tag("escape", lit(")"))),
        ),
        run: makeFormFunc(function* (ctx, node) {
            const value = yield* ctx.task.eval(node.children![0]!, ctx, []);
            return yield* callValue(
                ctx,
                (Object(value) as Stringable).__str__,
                value,
                [],
                true,
            );
        }),
    },
    i_body: {
        literal: true,
        def: tag("string", regex(/[^"\\]+/)),
        pure: true,
        run: makeFormFunc(function* (ctx, node) {
            return leafText(node);
        }),
    },
    regex: {
        def: tag(
            "regex",
            seq(
                ignored(lit("/")),
                regex(/(\[([^\]]|\\\])+\]|\\.|[^\\/\n])*/),
                ignored(lit("/")),
                regex(/[gimsuvy]*/), // cSpell: ignore gimsuvy
            ),
        ),
        run: makeFormFunc(function* (ctx, node) {
            return new RegExp(
                node.children![0]!.text!,
                node.children![1]!.text!,
            );
        }),
    },
    boolean: {
        def: seq(
            ignored(nothing()),
            alt(rule("boolean_true"), rule("boolean_false")),
        ),
        run: makeFormFunc(function* (ctx, node) {
            return node.children![0]!.type === "boolean_true";
        }),
        literal: true,
    },
    boolean_true: {
        def: kw("boolean", "true", "True", "TRUE"),
        literal: true,
    },
    boolean_false: {
        def: kw("boolean", "false", "False", "FALSE"),
        literal: true,
    },
    collection: {
        def: ssep(
            rule("blank"),
            op("punctuation", "["),
            cut(),
            bind(
                "guard",
                false,
                nothing(),
                alt(
                    rule("empty_collection"),
                    joined(
                        ignored(rule("ws_comma")),
                        rule("collection_item"),
                        false,
                        true,
                    ),
                ),
            ),
            op("punctuation", "]"),
        ),
        run: makeFormFunc(collectionValue),
        destructure: makeDestructureFunc(collectionDestructure),
    },
    ws_comma: { def: seq(rule("blank"), rule("comma"), rule("blank")) },
    empty_collection: { def: alt(rule("empty_list"), rule("empty_map")) },
    empty_list: { def: nothing() },
    empty_map: { def: op("operator", ":") },
    collection_item: {
        def: altFirst(
            rule("kw_arg"),
            rule("collection_shorthand"),
            rule("splat_arg"),
            rule("expr"),
        ),
    },
    collection_shorthand: {
        def: ssep(
            rule("blank"),
            ignored(rule("quote")),
            alt(rule("atom"), rule("par_exp")),
            op("operator", ":"),
        ),
    },
    quasiquote: {
        def: tag(
            "quoted",
            ssep(
                rule("blank"),
                op("punctuation", "{"),
                cut(),
                bind("guard", false, nothing(), rule("exprs")),
                op("punctuation", "}"),
            ),
        ),
        run: makeFormFunc(quasiquoteImpl),
    },
    par_exp: {
        def: ssep(
            rule("blank"),
            op("punctuation", "("),
            cut(),
            bind("guard", false, nothing(), rule("exprs")),
            op("punctuation", ")"),
        ),
        run: makeFormFunc(function* (ctx, node) {
            return new TailCall(node.children![0]!, ctx.env);
        }),
    },
    name: {
        def: tag("name", regex(/[_\p{XID_Start}][_\p{XID_Continue}]*/u)),
        run: makeFormFunc(nameValue),
        destructure: makeDestructureFunc(nameDestructure),
    },
});

/**
 * Every highlight tag name used anywhere in {@link backolonGrammar}, collected
 * by walking all of its combinator trees (e.g. for building a syntax-highlight
 * theme).
 */
export const all_tags = new Set(
    objectValues(backolonGrammar)
        .map((x) => x.def)
        .reduce(
            (prev, x) => [
                ...prev,
                ...walkCombinator<
                    string[],
                    void,
                    keyof typeof backolonGrammar,
                    any
                >(x, undefined, {
                    leaf: (node) =>
                        opDefs[node.op].hashFields
                            .flatMap((f) =>
                                f[1] === MixAction.Tag ? [f[0]] : [],
                            )
                            .map((f) => (node as any)[f]),
                    fold: (fields) => fields.flatMap((x) => x[2]),
                }),
            ],
            [] as string[],
        ),
);
// console.log({ all_tags });
// Object.entries(backolonGrammar).forEach(([rule, g]) => {
//     console.log(`${rule}: ${describeCombinator(Array.isArray(g) ? g[1] : g)}`);
// });

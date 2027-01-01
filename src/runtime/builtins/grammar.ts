// TODO: this is a massive file and will only get longer. Is there any way to split it up???

import {
    adopt,
    alt,
    altFirst,
    ambient,
    bind,
    cut,
    defineGrammar,
    die,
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
    parseCombinator,
    regex,
    rep,
    rule,
    seq,
    ssep,
    tag,
    try_,
    walkCombinator,
    yes,
} from "@r47onfire/nebula";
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
    collectionCapture,
    collectionDestructure,
    collectionValue,
    comparisonImpl,
    constructImpl,
    decimalValue,
    derefImpl,
    doImpl,
    exprsImpl,
    filterPipeImpl,
    fnImpl,
    forImpl,
    haystackHasNeedleImpl,
    hexEscape,
    ifImpl,
    indexingValue,
    integerLiteral,
    integerValue,
    invertedPredicateImpl,
    knownEscape,
    leafText,
    lengthImpl,
    letBlockImpl,
    letLoopImpl,
    makeAugmentedAssignment,
    makeBinaryMethod,
    makeCaptureFunc,
    makeDestructureFunc,
    makeFormFunc,
    makeLogicalMethod,
    mapPipeImpl,
    nameDestructure,
    nameValue,
    needleInHaystackImpl,
    negateImpl,
    nextExprImpl,
    normalPipeImpl,
    normalPredicateImpl,
    notImpl,
    numberValue,
    oldAssignmentImpl,
    optionImpl,
    posImpl,
    quasiquoteImpl,
    quoteImpl,
    readerMacroImpl,
    reducePipeImpl,
    refImpl,
    regexValue,
    richCollectionImpl,
    simpleLetImpl,
    stringValue,
    superOrBlockImpl,
    symImpl,
    ternaryImpl,
    thisImpl,
    trycatchImpl,
    uniqueSymImpl,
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
    blank: {
        doc: `Whitespace and comments, ignored between tokens.`,
        def: ignored(rep(false, alt(regex(/\s*/), rule("comment")))),
    },
    blank_required: {
        doc: `Whitespace and comments, at least one character of it.
Use to separate tokens that would otherwise merge.
.parent blank`,
        def: parseCombinator("(+blank)"),
    },
    blank_sameline: {
        doc: `Required whitespace and comments containing no newline.
Keeps what follows on the same line.
.parent blank_required`,
        def: parseCombinator("(=blank_required)"),
    },
    comment: {
        doc: `A comment.
Ignored like whitespace.
.parent blank`,
        def: tag("comment", alt(rule("block_comment"), rule("line_comment"))),
    },
    block_comment: {
        doc: `A block comment.
Block comments nest.
.parent comment`,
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
    line_comment: {
        doc: `A comment running to the end of the line.
.parent comment`,
        def: regex(/##(?!\[\[)[^\n]*(\n|$)/),
    },
    expr_sep: {
        doc: `A statement separator.
.parent blank`,
        def: ignored(rep(true, alt(rule("semi"), rule("nl"), rule("comment")))),
    },
    semi: {
        doc: `Semicolon
.parent expr_sep`,
        def: op("punctuation", ";"),
    },
    nl: {
        doc: `Newline
.parent expr_sep`,
        def: lit("\n"),
    },
    comma: {
        doc: `Comma
.parent expr_sep`,
        def: op("punctuation", ","),
    },
    exprs: {
        doc: `A sequence of expressions separated by [[expr_sep]].
Its value is the last expression's value, or null when there are no expressions.`,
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
        run: exprsImpl,
    },
    next_expr: {
        doc: `Zero or one expression.
The module loader parses and evaluates one statement at a time with this rule, so a ''use()'' call can change the grammar for the statements after it.
.parent exprs`,
        // nonempty: a round must consume something, so unparseable text
        // error-recovers into a BAD node instead of being silently
        // dropped; a trailing empty statement evaluates to Ellipsis
        def: nonempty(
            seq(
                opt(rule("expr_sep")),
                opt(rule("blank")),
                ignored(ambient("guard", nothing())),
                opt(rule("expr")),
            ),
        ),
        run: nextExprImpl,
    },
    expr: {
        doc: `Any expression.
A block expression or a simple expression.
.parent exprs`,
        def: parseCombinator("block_expr || simple_expr"),
    },

    // block_expr: let, if, while, foreach, trycatch, with, fn
    block_expr: {
        doc: `A compound expression starting with a keyword.
.parent expr`,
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
    strong_block: {
        doc: `A block expression that can only be a standalone construct, never an implicit-call argument or an operator operand.
Currently the only member is ''do''.
.parent block_expr`,
        def: alt(rule("do")),
    },
    let: {
        doc: `Declares bindings.
Without an ''in'', the bindings go into the current scope. With ''in'' (and a body), they are scoped to the body.
A bare name is initialized with null.
The left side may be a destructuring pattern.
A parenthesized name before the bindings makes it a named let: that name is a recursive loop function over the bindings.
.parent block_expr`,
        def: ssep(
            rule("blank"),
            kw("keyword", "let"),
            // commit: `let = 5` is a syntax error, not an assignment to a
            // variable named let
            cut(2),
            alt(rule("let_loop_block"), rule("let_block"), rule("simple_let")),
        ),
        run: makeFormFunc(function* (ctx, node) {
            return new TailCall(node.children[0]!, ctx.env, ctx);
        }),
    },
    // add a blank node before to prevent the single rule wrapped from being elided
    simple_let: {
        doc: `Declares the bindings in the current scope.
Evaluates to the last binding's value; ''export let ...'' exports everything declared.
.parent let`,
        def: seq(ignored(nothing()), rule("let_header")),
        run: makeFormFunc(simpleLetImpl),
    },
    let_header: {
        doc: `The bindings of a let, up to the ''in'' or the end of the statement.
.parent let`,
        def: bind(
            "guard",
            true,
            lookahead(false, kw("keyword", "in")),
            rule("let_bindings"),
        ),
    },
    let_bindings: {
        doc: `The comma-separated bindings of a let.
.parent let_header`,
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
        doc: `One let binding.
A name or destructuring pattern, with an optional initial value.
Without a value it starts as null.
.parent let_bindings`,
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
    let_assign_op: {
        doc: `The ''='' of a let binding.
.parent let_binding`,
        def: alt(rule("normal_assign")),
    },
    let_block: {
        doc: `A let with a scope block.
The bindings are scoped to the body, whose value is the let's value.
.parent let`,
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
        doc: `A named let
The parenthesized name is bound to a recursive function over the bindings, so calling it loops.
.parent let`,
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
        doc: `A conditional, as a block form.
The ''then'' or ''else'' is optional.
The value is the taken branch's value, or null when no branch is taken.
.parent block_expr`,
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
        doc: `The then/else part of an if with an else branch.
.parent if`,
        def: seq(
            rule("body_exprs", kw("keyword", "else", "end"), no()),
            rule("blank"),
            kw("keyword", "else"),
            rule("body_exprs", kw("keyword", "end"), yes()),
        ),
    },
    if_no_else: {
        doc: `The body of an if with no else branch.
.parent if`,
        def: seq(rule("body_exprs", kw("keyword", "end"), yes())),
    },
    while: {
        doc: `Repeats the body while the condition is truthy.
The loop's value is the last body value, the break value, or null if the body never ran.
.parent block_expr
.injected break(value) - exits the loop with the given value
.injected continue() - skips the rest of this iteration and goes to the next loop`,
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
        doc: `Iterates an iterable object.
Works with anything implementing the iteration protocol: ''__iter__'' returns an iterator whose ''__next__'' returns items until it returns [[Ellipsis]].
The left side is a pattern each item is destructured into.
See [[gen]].
.parent block_expr
.injected break(value) - exits the loop with the given value
.injected continue() - skips the rest of this iteration and goes to the next loop`,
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
        doc: `Runs the guarded body, and handles errors.
''catch'' blocks handle matched errors; the ''else'' block run when no error occurred; the ''finally'' block always runs at the end whether there was an error or not.
.parent block_expr`,
        def: ssep(
            rule("blank"),
            kw("keyword", "try"),
            seq(
                rule("trycatch_guarded"),
                cut(2),
                rep(false, rule("trycatch_handler")),
                opt(rule("trycatch_else")),
                opt(rule("trycatch_finally")),
                ignored(opt(seq(rule("blank"), kw("keyword", "end")))),
            ),
        ),
        run: makeFormFunc(trycatchImpl),
    },
    trycatch_guarded: {
        doc: `The guarded body of a try, up to the first catch, else, finally, or end.
.parent trycatch`,
        def: rule(
            "body_exprs",
            kw("keyword", "catch", "finally", "else", "end"),
            no(),
        ),
    },
    trycatch_handler: {
        doc: `One catch handler of a try.
The guard expression looks like ''name = class''; if the error thrown is an instance of ''class'', then the value will be bound to ''name'' within the handler block.
The name binding is optional.
.parent trycatch
.injected resume(value) - Resumes the error value with a `,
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
        doc: `The else body of a try.
Runs when the guarded body did not raise an error.
.parent trycatch`,
        def: seq(
            rule("blank"),
            kw("keyword", "else"),
            rule("body_exprs", kw("keyword", "finally", "end"), no()),
        ),
    },
    trycatch_finally: {
        doc: `The finally body of a try.
Run whenever the try finishes, error or not.
.parent trycatch`,
        def: seq(
            rule("blank"),
            kw("keyword", "finally"),
            rule("body_exprs", kw("keyword", "end"), no()),
        ),
    },
    with: {
        doc: `A context manager block.
The value given as the manager has ''__enter__()'' called before the body and ''__exit__()'' after, however the body finishes. Naming a target binds ''__enter__'''s result to it. ''__exit__'' returning truthy suppresses an error from the body; falsy lets an outer handler resume back into the body.
.parent block_expr`,
        def: ssep(
            rule("blank"),
            kw("keyword", "with"),
            seq(rule("expr"), rule("body_exprs", kw("keyword", "end"), yes())),
        ),
        run: makeFormFunc(withImpl),
    },
    fn: {
        doc: `Creates a function.
Parameters may have defaults (''name = value''), be rest (''...name'') or keyword-rest (''...:name''), be macro (''\`name'', receiving the unevaluated form) or block (''^name'') parameters, or declare enum options (''name: [options]'').
A parameter may instead be a destructuring pattern (''[a, b]'', ''[\`x:]'') or a this form (''@x'', assigning the argument to ''@x'' -- the constructor shorthand); such parameters may have defaults and options, but cannot be macro, block, ref, or rest parameters.
If the body's first element is a pure literal string, it is the function's docstring.
.parent block_expr
.injected return(value) - returns from the call immediately with the given value.`,
        def: ssep(
            rule("blank"),
            kw("keyword", "fn"),
            op("punctuation", "("),
            cut(2),
            rule("param_args"),
            seq(
                op("punctuation", ")"),
                rule("body_exprs", kw("keyword", "end"), yes()),
            ),
        ),
        run: makeFormFunc(fnImpl),
    },
    always: {
        doc: `A reactive block.
The body re-runs whenever one of the watched names is assigned a new value.
Syntax inspired by Verilog.
.parent block_expr`,
        def: ssep(
            rule("blank"),
            kw("keyword", "always"),
            seq(
                cut(2),
                ignored(tag("keyword", lit("@"))),
                cut(2),
                rule("par_exp"),
                rule("body_exprs", kw("keyword", "end"), yes()),
            ),
        ),
        run: makeFormFunc(alwaysImpl),
    },
    do: {
        doc: `A generic block
A sequence of statements as one expression, whose value is the last expression's value.
.parent strong_block`,
        def: ssep(
            rule("blank"),
            kw("keyword", "do", "begin"),
            rule("body_exprs", kw("keyword", "end"), yes()),
        ),
        run: makeFormFunc(doImpl),
    },
    body_exprs: {
        doc: `Parameterized rule used for most block expressions' bodies.
Accepts a single expression on the same line, or a statement list running to the ''end'' parameter.
.parent block_expr
.param end - rule that ends the block when matched
.param consume - whether to consume the end marker`,
        params: ["end", "consume"],
        def: bind(
            "guard",
            false,
            lookahead(false, param("end")),
            seq(
                altFirst(
                    seq(
                        rule("blank_sameline"),
                        // While parsing the body, an inner block's
                        // same-line body may only claim an end marker
                        // on its own line (see the consume below, which
                        // sits outside this bind and so uses the
                        // enclosing body's separator, or any-line at
                        // the outermost level).
                        bind(
                            "end_sep",
                            false,
                            rule("blank_sameline"),
                            seq(
                                ignored(ambient("guard", nothing())),
                                rule("expr"),
                            ),
                        ),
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
                        // A same-line body is self-delimiting: nested
                        // inside another body, only an end marker on
                        // the same line closes it -- an end on a later
                        // line belongs to the enclosing block
                        ignored(
                            if_(
                                param("consume"),
                                opt(
                                    seq(
                                        opt(ambient("end_sep", rule("blank"))),
                                        param("end"),
                                    ),
                                ),
                                nothing(),
                            ),
                        ),
                    ),
                    seq(
                        bind(
                            "end_sep",
                            false,
                            rule("blank_sameline"),
                            rule("exprs"),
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
            ),
        ),
        run: makeFormFunc(bodyExprsImpl),
    },
    simple_expr: {
        doc: `A non-block expression.
Typically composed of binary operators.
.parent expr`,
        def: rule("cascade", rule("pipe")),
    },
    binary_op: {
        doc: `Parameterized rule use for most infix operator implementations.
.parent simple_expr
.param nomatch - fallback if the operator at this level is not matched - typically the next precedence level down.
.param op - the actual operator symbol
.param lhs - rule defining what can appear on the left side of this operator
.param rhs - rule defining what can appear on the right side of this operator
.param guard - matched right after the op and ignored, used to check for things that cannot come right after this op, such as ''='' which should parse as compound assignment instead`,
        params: ["nomatch", "op", "lhs", "rhs", "guard"],
        def: alt(
            adopt(
                ssep(
                    rule("blank"),
                    param("lhs"),
                    param("op"),
                    ignored(param("guard")),
                    cut(2),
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
        doc: `Applies a sequence of operations to a receiver.
Evaluates each section against the receiver, for effect, and returns the receiver.
Sections are member accesses, calls, and assignments written as if the receiver were in front of them.
The ?.. form skips subsequent sections when the receiver is nullish.
.parent simple_expr
.operator binary
..associativity chain
..parent pipe`,
        params: ["operand"],
        def: alt(
            seq(
                param("operand"),
                rep(
                    true,
                    seq(
                        opt(rule("blank")),
                        rule("cascade_op"),
                        opt(rule("blank")),
                        ignored(lookahead(true, rule("member"))),
                        cut(2),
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
    cascade_op: {
        doc: `A cascade operator.
.parent cascade`,
        def: alt(rule("up_dot_null"), rule("up_dot")),
    },
    up_dot: {
        doc: `Normal cascade operator.
.parent cascade_op`,
        def: op("operator", ".."),
    },
    up_dot_null: {
        doc: `Null-aware cascade operator.
.parent cascade_op`,
        def: op("operator", "?.."),
    },

    // left associative
    pipe: {
        doc: `Piping values through expressions.
The right side is evaluated with ''it'' bound to the left side's value (per element, for the collection forms).
.parent simple_expr
.operator binary
..associativity left
..parent implicit_call`,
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
        doc: `A pipe operator.
.parent pipe`,
        def: alt(
            rule("normal_pipe"),
            rule("filter_pipe"),
            rule("map_pipe"),
            rule("reduce_pipe"),
        ),
    },
    normal_pipe: {
        doc: `Simple pipe.
Evaluates the right side with ''it'' bound to the left side's value.
.parent pipe_op`,
        def: op("operator", "|>"),
        run: makeFormFunc(normalPipeImpl),
    },
    filter_pipe: {
        doc: `Filter pipe.
Keeps the elements the right side, evaluated with ''it'' bound to each element, is truthy for.
.parent pipe_op`,
        def: op("operator", "|?>"),
        run: makeFormFunc(filterPipeImpl),
    },
    map_pipe: {
        doc: `Map pipe.
Evaluates the right side with ''it'' bound to each element, collecting the results into a new list.
.parent pipe_op`,
        def: op("operator", "|*>"),
        run: makeFormFunc(mapPipeImpl),
    },
    reduce_pipe: {
        doc: `Reduce pipe.
Folds the elements into an accumulator starting at the seed, evaluating the right side with ''_'' as the accumulator and ''it'' as each element.
.parent pipe_op`,
        def: seq(
            op("operator", "|+>"),
            cut(2),
            op("punctuation", "["),
            bind("guard", false, nothing(), rule("exprs")),
            op("punctuation", "]"),
        ),
        run: makeFormFunc(reducePipeImpl),
    },

    // implicit_call/implicit_args and explicit_call/explicit_args
    // delegate here so their CST nodes just say "call" and "args"
    call: {
        doc: `A function call.
.protocol call
.renamingtrampoline
.parent postfix`,
        params: ["form"],
        def: param("form"),
        run: makeFormFunc(callImpl),
    },
    // the maybe-call form (`callee?.(args)`) shares the call
    // implementation; its node type is how the implementation knows the
    // callee may be null and the call then does not happen
    maybe_call: {
        doc: `Null-aware call.
If the value being called is nullish, the null value will be returned instead without evaluating any of the arguments.
.renamingtrampoline
.parent postfix`,
        params: ["form"],
        def: param("form"),
        run: makeFormFunc(callImpl),
    },
    // the construct-call form (`callee::(args)`): like a call, but it
    // constructs an instance of the callee instead of invoking it
    construct: {
        doc: `Constructor call.
Constructs an instance of the callee.
.protocol new
.renamingtrampoline
.parent postfix`,
        params: ["form"],
        def: param("form"),
        run: makeFormFunc(constructImpl),
    },
    args: {
        doc: `Common argument list node type for call expressions.
.renamingtrampoline
.parent explicit_args`,
        params: ["form"],
        def: param("form"),
    },

    // right associative
    // implicit call is speculative since it's implicit, so if the arguments can't be parsed for any reason, give up and try assign_rev
    implicit_call: {
        doc: `A call without parentheses
The callee is followed by comma-separated arguments on the same line.
It nests to the right, so ''f g h'' is ''f(g(h))''; write ''f g, h'' for ''f(g, h)''.
.parent simple_expr
.operator binary
..associativity right
..parent assign_rev`,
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
        doc: `Arguments for an implicit call.
.renamedto args
.parent implicit_call`,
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
        doc: `An omitted argument between two commas.
Forces the default expression to be used.
.parent args`,
        def: seq(nothing(), lookahead(true, rule("comma"))), // only between commas
    },

    // only valid as a direct argument to a call or collection
    kw_arg: {
        doc: `A keyword-value pair.
A keyword argument to a function call, or a value entry in a collection literal.
Only valid as a direct argument or collection item.
.parent implicit_args`,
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
    kw_arg_op: {
        doc: `Separators for keyword arguments.
.parent kw_arg`,
        def: alt(rule("kw")),
    },
    kw: {
        doc: `The colon separating a keyword argument's name from its value.
.parent kw_arg_op`,
        def: op("operator", ":"),
    },
    // only valid as a direct argument to a call or collection
    splat_arg: {
        doc: `Spread argument marker.
Only valid as a direct argument or collection item.
.parent implicit_args`,
        def: adopt(
            ssep(
                rule("blank"),
                donate(alt(rule("splat"), rule("splat_kw"))),
                cut(2),
                rule("factor"),
            ),
        ),
    },
    splat: {
        doc: `Spread of iterable into positional arguments.
.parent splat_arg`,
        def: op("operator", "..."),
    },
    splat_kw: {
        doc: `Spread of mapping into keyword arguments.
.parent splat_arg`,
        def: op("operator", "...:"),
    },

    // left associative
    assign_rev: {
        doc: `Transposed assignment.
Assigns the left side's value to the target on the right.
.parent simple_expr
.operator binary
..associativity left
..parent assignment`,
        def: rule(
            "binary_op",
            rule("assignment"),
            donate(rule("assign_rev_op")),
            rule("assign_rev"),
            rule("assignment"),
            nothing(),
        ),
    },
    assign_rev_op: {
        doc: `Valid operators for transposed assignment.
.parent assign_rev`,
        def: alt(rule("arrow")),
    },
    arrow: {
        doc: `The reverse assignment operator.
''value -> target'' assigns value to target.
.parent assign_rev_op`,
        def: op("operator", "->"),
        run: makeFormFunc(assignRevImpl),
    },

    // strongly right associative
    assignment: {
        doc: `Normal assignment.
The left side may be a destructuring pattern.
.parent simple_expr
.operator binary
..associativity strongRight
..parent ternary`,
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
        doc: `An assignment operator, plain or augmented.
.parent assignment`,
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
        doc: `Assignment evaluating to the original value of the target before it was assigned.
.protocol set
.parent assign_op`,
        def: op("operator", "<-"),
        run: makeFormFunc(oldAssignmentImpl),
    },
    normal_assign: {
        doc: `Assignment evaluating to the new value being assigned.
.protocol set
.parent assign_op`,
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
        doc: `Logical and assignment, short-circuiting.
In ''a &&= b'', if a is truthy, evaluates b and assigns the result to a.
.parent assign_op`,
        def: seq(ignored(rule("logical_and")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("&&"),
    },
    logical_or_assign: {
        doc: `Logical or assignment, short-circuiting.
In ''a ||= b'', if a is falsy, evaluates b and assigns the result to a.
.parent assign_op`,
        def: seq(ignored(rule("logical_or")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("||"),
    },
    bitwise_and_assign: {
        doc: `Augmented assignment with bitwise and.
.protocol iand
.parent assign_op`,
        def: seq(ignored(rule("bitwise_and")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("and"),
    },
    bitwise_or_assign: {
        doc: `Augmented assignment with bitwise or.
.protocol ior
.parent assign_op`,
        def: seq(ignored(rule("bitwise_or")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("or"),
    },
    bitwise_xor_assign: {
        doc: `Augmented assignment with bitwise xor.
.protocol ixor
.parent assign_op`,
        def: seq(ignored(rule("bitwise_xor")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("xor"),
    },
    shift_left_assign: {
        doc: `Augmented assignment with shift left.
.protocol ishl
.parent assign_op`,
        def: seq(ignored(rule("shift_left")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("shl"),
    },
    shift_right_assign: {
        doc: `Augmented assignment with shift right.
.protocol ishr
.parent assign_op`,
        def: seq(ignored(rule("shift_right")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("shr"),
    },
    add_assign: {
        doc: `Augmented assignment with addition.
.protocol iadd
.parent assign_op`,
        def: seq(ignored(rule("add")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("add"),
    },
    sub_assign: {
        doc: `Augmented assignment with subtraction.
.protocol isub
.parent assign_op`,
        def: seq(ignored(rule("sub")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("sub"),
    },
    mul_assign: {
        doc: `Augmented assignment with multiplication.
.protocol imul
.parent assign_op`,
        def: seq(ignored(rule("mul")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("mul"),
    },
    div_assign: {
        doc: `Augmented assignment with division.
.protocol idiv
.parent assign_op`,
        def: seq(ignored(rule("div")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("div"),
    },
    mod_assign: {
        doc: `Augmented assignment with modulo.
.protocol imod
.parent assign_op`,
        def: seq(ignored(rule("mod")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("mod"),
    },
    format_assign: {
        doc: `Augmented assignment with string formatting.
.protocol iformat
.parent assign_op`,
        def: seq(ignored(rule("format")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("format"),
    },
    pow_assign: {
        doc: `Augmented assignment with exponentiation.
.protocol ipow
.parent assign_op`,
        def: seq(ignored(rule("pow")), ignored(rule("normal_assign"))),
        run: makeAugmentedAssignment("pow"),
    },

    // right associative
    ternary: {
        doc: `C-style conditional expression.
.parent simple_expr
.operator binary
..associativity right
..parent logical`,
        // Allow block expressions inside ternaries.
        def: alt(
            ssep(
                rule("blank"),
                rule("logical"),
                op("operator", "?"),
                cut(2),
                altFirst(rule("block_expr"), rule("assignment")),
                cut(2),
                op("operator", ":"),
                altFirst(rule("block_expr"), rule("ternary")),
            ),
            rule("logical"),
        ),
        run: makeFormFunc(ternaryImpl),
    },

    // left associative
    logical: {
        doc: `Logical operations.
The result is the deciding operand, not a coerced boolean, and the other side is only evaluated when needed (short-circuiting).
.parent simple_expr
.operator binary
..associativity left
..parent comparison`,
        def: rule(
            "binary_op",
            rule("comparison"),
            donate(rule("logical_op")),
            rule("logical"),
            rule("comparison"),
            lookahead(false, rule("assign_op")),
        ),
    },
    logical_op: {
        doc: `A logical operator.
.parent logical`,
        def: alt(rule("logical_and"), rule("logical_or")),
    },
    logical_and: {
        doc: `Logical and.
The right side is evaluated only when the left is truthy, and the result is the deciding operand.
.parent logical_op`,
        def: alt(op("operator", "&&"), kw("operator", "and")),
        run: makeLogicalMethod(true),
    },
    logical_or: {
        doc: `Logical or.
The right side is evaluated only when the left is falsy, and the result is the deciding operand.
.parent logical_op`,
        def: alt(op("operator", "||"), kw("operator", "or")),
        run: makeLogicalMethod(false),
    },

    // chain associative
    comparison: {
        doc: `Comparisons.
''a < b < c'' means ''a < b && b < c'', except b is only evaluated once.
.parent simple_expr
.operator binary
..associativity chain
..parent predicate`,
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
        doc: `A comparison operator.
.parent comparison`,
        def: alt(
            rule("equal"),
            rule("not_equal"),
            rule("lte"),
            rule("gte"),
            rule("less"),
            rule("greater"),
        ),
    },
    equal: {
        doc: `Equality.
.protocol eq
.parent comparison_op`,
        def: op("operator", "=="),
    },
    not_equal: {
        doc: `Inequality.
.protocol ne
.parent comparison_op`,
        def: op("operator", "!="),
    },
    lte: {
        doc: `Less than or equal.
.protocol le
.parent comparison_op`,
        def: op("operator", "<="),
    },
    gte: {
        doc: `Greater than or equal.
.protocol ge
.parent comparison_op`,
        def: op("operator", ">="),
    },
    less: {
        doc: `Less than.
.protocol lt
.parent comparison_op`,
        def: op("operator", "<"),
    },
    greater: {
        doc: `Greater than.
.protocol gt
.parent comparison_op`,
        def: op("operator", ">"),
    },

    // left associative: x is P is a flipped call, P(x) -- the right
    // side is just a postfix, so the predicate is a callable chain and
    // nothing else can be swallowed into it
    predicate: {
        doc: `A predicate test.
''a is b'' is equivalent to a function call: ''bool(b(a))''.
.parent simple_expr
.operator binary
..associativity left
..parent containment`,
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
        doc: `A predicate operator.
.parent predicate`,
        def: alt(rule("normal_predicate"), rule("inverted_predicate")),
    },
    normal_predicate: {
        doc: `Normal predicate operator.
.parent predicate_op`,
        def: kw("operator", "is"),
        run: makeFormFunc(normalPredicateImpl),
    },
    inverted_predicate: {
        doc: `Negated predicate operator.
.parent predicate_op`,
        def: ssep(rule("blank"), kw("operator", "is"), kw("operator", "not")),
        run: makeFormFunc(invertedPredicateImpl),
    },

    // non associative
    containment: {
        doc: `Containment tests.
Whether a needle is in a haystack, or a haystack has a needle.
.parent simple_expr
.operator binary
..associativity none
..parent bitwise`,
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
        doc: `A containment operator.
.parent containment`,
        def: alt(rule("needle_in_haystack"), rule("haystack_has_needle")),
    },
    needle_in_haystack: {
        doc: `The containment operator, needle first.
Whether the left side is contained in the right side.
.protocol contains
.parent containment_op`,
        def: alt(
            op("operator", "<:"),
            seq(ignored(ambient("guard", nothing())), kw("operator", "in")),
        ),
        run: makeFormFunc(needleInHaystackImpl),
    },
    haystack_has_needle: {
        doc: `The containment operator, haystack first.
Whether the right side is contained in the left side.
.protocol contains
.parent containment_op`,
        def: alt(op("operator", ":>"), kw("operator", "has")),
        run: makeFormFunc(haystackHasNeedleImpl),
    },

    // left associative
    bitwise: {
        doc: `Bitwise operations.
.parent simple_expr
.operator binary
..associativity left
..parent bitshift`,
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
        doc: `A bitwise operator.
.parent bitwise`,
        def: alt(rule("bitwise_and"), rule("bitwise_or"), rule("bitwise_xor")),
    },
    bitwise_and: {
        doc: `Bitwise and.
.protocol and
.parent bitwise_op`,
        def: op("operator", "&"),
        run: makeBinaryMethod("and"),
    },
    bitwise_or: {
        doc: `Bitwise or.
.protocol or
.parent bitwise_op`,
        def: op("operator", "|"),
        run: makeBinaryMethod("or"),
    },
    bitwise_xor: {
        doc: `Bitwise xor.
.protocol xor
.parent bitwise_op`,
        def: op("operator", "^"),
        run: makeBinaryMethod("xor"),
    },

    // left associative
    bitshift: {
        doc: `Bit shift expression.
.parent simple_expr
.operator binary
..associativity left
..parent sum`,
        def: rule(
            "binary_op",
            rule("sum"),
            donate(rule("bitshift_op")),
            rule("bitshift"),
            rule("sum"),
            lookahead(false, rule("assign_op")),
        ),
    },
    bitshift_op: {
        doc: `A shift operator.
.parent bitshift`,
        def: alt(rule("shift_left"), rule("shift_right")),
    },
    shift_left: {
        doc: `Shift left.
.protocol shl
.parent bitshift_op`,
        def: op("operator", "<<"),
        run: makeBinaryMethod("shl"),
    },
    shift_right: {
        doc: `Shift right.
.protocol shr
.parent bitshift_op`,
        def: op("operator", ">>"),
        run: makeBinaryMethod("shr"),
    },

    // left associative
    sum: {
        doc: `Addition and subtraction.
.parent simple_expr
.operator binary
..associativity left
..parent term`,
        def: rule(
            "binary_op",
            rule("term"),
            donate(rule("sum_op")),
            rule("sum"),
            rule("term"),
            lookahead(false, rule("assign_op")),
        ),
    },
    sum_op: {
        doc: `An addition or subtraction operator.
.parent sum`,
        def: alt(rule("add"), rule("sub")),
    },
    add: {
        doc: `Add.
.protocol add
.parent sum_op`,
        def: op("operator", "+"),
        run: makeBinaryMethod("add"),
    },
    sub: {
        doc: `Subtract.
.protocol sub
.parent sum_op`,
        def: op("operator", "-"),
        run: makeBinaryMethod("sub"),
    },

    // left associative
    term: {
        doc: `Multiplication and friends.
.parent simple_expr
.operator binary
..associativity left
..parent factor`,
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
        doc: `A term-level operator.
.parent term`,
        def: alt(
            rule("mul"),
            rule("div"),
            rule("mod"),
            rule("format"),
            rule("matmul"),
        ),
    },
    mul: {
        doc: `Multiply.
.protocol mul
.parent term_op`,
        def: op("operator", "*"),
        run: makeBinaryMethod("mul"),
    },
    div: {
        doc: `Divide.
.protocol div
.parent term_op`,
        def: op("operator", "/"),
        run: makeBinaryMethod("div"),
    },
    mod: {
        doc: `Modulo.
.protocol mod
.parent term_op`,
        def: op("operator", "%"),
        run: makeBinaryMethod("mod"),
    },
    format: {
        doc: `The string formatting operator.
.protocol format
.parent term_op`,
        def: op("operator", "%%"),
        run: makeBinaryMethod("format"),
    },
    matmul: {
        doc: `The matrix multiplication operator.
.protocol matmul
.parent term_op`,
        def: op("operator", "@"),
        run: makeBinaryMethod("matmul"),
    },

    // right associative
    factor: {
        doc: `Exponentiation.
.parent simple_expr
.operator binary
..associativity right
..parent postfix`,
        def: rule(
            "binary_op",
            rule("postfix"),
            donate(rule("factor_op")),
            rule("postfix"),
            rule("factor"),
            lookahead(false, rule("assign_op")),
        ),
    },
    factor_op: {
        doc: `Operators at exponentiation level.
.parent factor`,
        def: alt(rule("pow")),
    },
    pow: {
        doc: `Exponentiation.
.protocol pow
.parent factor_op`,
        def: op("operator", "**"),
        run: makeBinaryMethod("pow"),
    },

    // postfix: a call binds to a whole indexing chain, so calls and
    // indexing are one left-associative level entered through here
    postfix: {
        doc: `Postfix operations.
.parent simple_expr`,
        def: altFirst(
            rule("explicit_call"),
            rule("null_call"),
            rule("construct_call"),
            rule("indexing"),
        ),
    },
    explicit_call: {
        doc: `Normal function call with parentheses.
.renamedto call
.parent postfix`,
        def: rule("call_ish", rule("call", nothing())),
    },
    null_call: {
        doc: `Null-aware function call.
.renamedto maybe_call
When the callee is nullish, the arguments are not evaluated and the result is the nullish value.
.parent postfix`,
        // (seq to keep null_dot from causing the output node from being called null_dot instead of maybe_call)
        def: rule("call_ish", rule("maybe_call", seq(rule("null_dot")))),
    },
    construct_call: {
        doc: `Call a constructor.
Constructs an instance of the callee.
.renamedto construct
.parent postfix`,
        def: rule("call_ish", rule("construct", op("punctuation", "::"))),
    },
    call_ish: {
        doc: `Parameterized rule to implement forms that look like an explicit function call.
.parent postfix
.param sep - What to parse in between the callee and parenthesized arguments list.`,
        params: ["sep"],
        def: adopt(
            ssep(
                rule("blank"),
                rule("postfix"),
                donate(param("sep")),
                op("punctuation", "("),
                cut(2),
                rule("explicit_args"),
                op("punctuation", ")"),
            ),
        ),
    },
    explicit_args: {
        doc: `Parenthesized arguments list.
.renamedto args
.parent call_ish`,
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
    param_args: {
        doc: `Parenthesized parameter list of a [[fn]].
Like [[explicit_args]], plus [[pattern_options]] so a destructuring or ''@member'' parameter can declare enum options.
.renamedto args
.parent fn`,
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
                            rule("pattern_options"),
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
    pattern_options: {
        doc: `Enum options for a destructuring or ''@member'' parameter: ''[a, b]: [options]'' or ''@x: [options]'', optionally with a default (''= value'').
Only valid in a [[fn]] parameter list; see [[fn]].
.parent param_args`,
        def: adopt(
            ssep(
                rule("blank"),
                alt(rule("collection"), rule("this")),
                donate(rule("kw_arg_op")),
                rule("expr"),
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
        doc: `Member-access dotted path.
Each link reads a member of the value so far, with ''?.'' links short-circuiting the rest of the chain on nullish values.
.parent simple_expr`,
        def: alt(
            seq(
                rule("postfix"),
                // one `.member` / `?.member` step of the chain. A
                // computed key (a parenthesized form) may only follow
                // a plain dot: after a null dot, a parenthesized form
                // is a maybe-call's argument list instead (`a?.(args)`
                // calls a), so the chain stops there and the postfix
                // rules get to claim it.
                rep(
                    true,
                    alt(
                        seq(
                            opt(rule("blank")),
                            rule("dot"),
                            opt(rule("blank")),
                            cut(2),
                            rule("member"),
                        ),
                        seq(
                            opt(rule("blank")),
                            rule("null_dot"),
                            opt(rule("blank")),
                            cut(2),
                            rule("static_member"),
                        ),
                    ),
                ),
            ),
            rule("primary"),
        ),
        run: makeFormFunc(indexingValue),
    },
    dot: {
        doc: `Normal member access.
.parent indexing`,
        def: op("operator", "."),
    },
    null_dot: {
        doc: `Null-aware member access.
The rest of the chain is skipped when the value is nullish.
.parent indexing`,
        def: op("operator", "?."),
    },

    // what may follow a dot: a static key, an index, or a computed key
    member: {
        doc: `Valid expression after a single [[dot]] in an [[indexing]] chain.
.parent indexing`,
        def: alt(rule("static_member"), rule("par_exp")),
    },

    // what may follow a null dot: a static key or an index only
    static_member: {
        doc: `Valid expression after a single [[null_dot]] in an [[indexing]] chain.
.parent member`,
        def: alt(rule("name"), rule("int")),
    },

    // primary: unary operators or atom
    primary: {
        doc: `Tightly binding operators and literals.
.parent simple_expr`,
        def: alt(rule("unary"), rule("atom")),
    },

    // these are all prefix unary
    unary: {
        doc: `A prefix unary expression.
.parent primary`,
        def: alt(rule("member_prefix"), rule("func_prefix")),
    },
    func_prefix: {
        doc: `Prefix operator applied to an expression.
.parent unary
.operator unary
..associativity right
..parent factor`,
        def: adopt(
            ssep(
                rule("blank"),
                donate(rule("func_prefix_op")),
                cut(2),
                rule("factor"),
            ),
        ),
    },
    member_prefix: {
        doc: `Prefixed name special forms: '':name'', ''::name'', ''.name''.
The member must be adjacent to the prefix -- no space after the '':'', ''::'', or ''.'' -- so '': fn'' is a ternary colon followed by a [[name]] or [[fn]], not a symbol, and ''a: 1'' outside an argument or collection item position does not parse as a call with a symbol argument. (''@name'' is adjacent the same way; see [[this]].)
.parent unary
.operator unary
..associativity right
..parent primary`,
        def: adopt(
            seq(
                donate(rule("member_prefix_op")),
                // Check for space first and skip the rule without cutting if so
                lookahead(false, rule("blank_required")),
                cut(2),
                rule("member"),
            ),
        ),
    },
    quote_prefix: {
        doc: `Hardcoded quoted expression.
See [[quote]].
.parent kw_arg`,
        def: adopt(
            ssep(rule("blank"), donate(rule("quote")), cut(2), rule("member")),
        ),
    },
    func_prefix_op: {
        doc: `A prefix operator that applies to an expression.
.parent func_prefix`,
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
            rule("ref"),
            rule("deref"),
        ),
    },
    length: {
        doc: `Length of a collection.
.protocol len
.parent func_prefix_op`,
        def: op("operator", "#"),
        run: makeFormFunc(lengthImpl),
    },
    rich_collection: {
        doc: `Rich collection.
Transforms a list or object into a [[Set#core:builtins.__grammar__.rich_collection]] or [[Map#core:builtins.__grammar__.rich_collection]] respectively.
.parent func_prefix_op`,
        def: op("operator", "%"),
        run: makeFormFunc(richCollectionImpl),
    },
    negate: {
        doc: `Unary negation.
.protocol neg
.parent func_prefix_op`,
        def: op("operator", "-"),
        run: makeFormFunc(negateImpl),
    },
    abs: {
        doc: `Unary absolute value.
.protocol abs
.parent func_prefix_op`,
        def: op("operator", "+"),
        run: makeFormFunc(posImpl),
    },
    not: {
        doc: `Logical negation.
Returns the inverse of the value's reported truthiness value.
.protocol bool
.parent func_prefix_op`,
        def: op("operator", "!"),
        run: makeFormFunc(notImpl),
    },
    bit_not: {
        doc: `Bitwise negation.
.protocol invert
.parent func_prefix_op`,
        def: op("operator", "~"),
        run: makeFormFunc(bitNotImpl),
    },
    quote: {
        doc: `Quoted expression.
A name quotes to its own text; anything else quotes to a Block holding the form, which evaluates it in the environment the quote was written in when called, rather than evaluating the form now.
.parent func_prefix_op`,
        def: op("operator", "`"),
        run: makeFormFunc(quoteImpl),
    },
    unquote: {
        doc: `Unquote (for inside a [[quasiquote]]).
The form is evaluated and its value spliced into the template.
.parent func_prefix_op`,
        def: op("operator", "$"),
        run: makeFormFunc(unquoteImpl),
    },
    unquote_splicing: {
        doc: `Unquote-splicing (for inside a [[quasiquote]]).
The form evaluates to a list of items, spliced into the template in place.
.parent func_prefix_op`,
        def: op("operator", "$."),
        run: makeFormFunc(unquoteSplicingImpl),
    },
    // never produced by parsing: the synthetic form an unquote's value is
    // embedded as, built by the template rewrite
    value: {
        doc: `Synthetic value for [[quasiquote]] templates.
Never produced by parsing.
.parent atom`,
        def: nothing(),
        run: makeFormFunc(valueImpl),
    },

    reader_macro: {
        doc: `TeX-style reader macro.
''\\name'' followed by whatever syntax the macro's rule defines.
New reader macros should be added as an alternative of [[some_reader_macro]] of the form ''seq(ignored(kw("keyword", name)), ...)'', with the ''...'' containing the actual grammar of what is to be parsed next (see [[register_reader_macro#core:grammar.register_reader_macro]]).
.parent atom`,
        def: tag(
            "reader_macro",
            seq(ignored(lit("\\")), rule("some_reader_macro")),
        ),
        run: makeFormFunc(readerMacroImpl),
    },
    some_reader_macro: {
        doc: `The registered reader macros, one alternative each.
By default, always fails, but other modules may add options.
.parent reader_macro`,
        def: altFirst(die("unknown reader macro")),
        run: makeFormFunc(readerMacroImpl),
    },
    this: {
        doc: `This-reference.
Bare ''@'' is the receiver of the enclosing method itself; ''@name'' (no space after the ''@'', so ''@end'' is the member named end and ''@ end'' is bare ''@'' followed by the end keyword), ''@.name'' (spaces allowed around the dot), and ''@(key)'' are references to its members. Errors when there is no this. Infix ''@'' between two operands is [[matmul]], not this.
.parent atom`,
        // Adjacency is expressed by putting no blank rule between the
        // tokens: seq() matches its items back to back, unlike ssep().
        def: seq(
            op("operator", "@"),
            opt(
                alt(
                    seq(
                        opt(rule("blank_sameline")),
                        rule("option"),
                        opt(rule("blank_sameline")),
                        rule("member"),
                    ),
                    rule("par_exp"),
                    rule("name"),
                ),
            ),
        ),
        run: makeFormFunc(thisImpl),
    },
    super_or_block: {
        doc: `Super-reference, or block marker in a parameter list.
In an expression, ''^name'' (no space after the ''^'', like ''@name''; see [[this]]) is ''super().name'', a reference to the member of the next class in the search order after the defining class, bound to the same receiver, so it can be read, called (''^method()''), assigned (''^name = value''), and deleted like any member reference.
''^.name'' (spaces allowed around the dot) and ''^(key)'' are the other member forms, and bare ''^'' is the ''super()'' proxy itself.
It uses whatever ''super'' is in scope -- inside a class body (see [[class#core:oop.__grammar__.class]]), ''core:oop'' injects the zero-argument ''super()'' this needs -- and errors when there is no ''super'' in scope. 
Infix ''^'' between two operands is [[bitwise_xor]], not this.
In a parameter list, ''^name'' instead marks a block parameter, which binds the argument's form as a block (see [[fn]]).
.parent atom`,
        def: seq(
            op("operator", "^"),
            opt(
                alt(
                    seq(
                        opt(rule("blank_sameline")),
                        rule("option"),
                        opt(rule("blank_sameline")),
                        rule("member"),
                    ),
                    rule("par_exp"),
                    rule("name"),
                ),
            ),
        ),
        run: makeFormFunc(superOrBlockImpl),
    },
    ref: {
        doc: `Referencing operator.
Returns a reference to an assignable slot, such as a variable, member, or item.
It can be read, assigned, and deleted through the reference object.
.parent func_prefix_op`,
        def: op("operator", "&"),
        run: makeFormFunc(refImpl),
    },
    deref: {
        doc: `Dereference a reference.
Reads the value it points at.
.protocol get
.parent func_prefix_op`,
        def: op("operator", "*"),
        run: makeFormFunc(derefImpl),
    },

    member_prefix_op: {
        doc: `A prefix form that applies to literal name
.parent member_prefix`,
        def: alt(rule("sym"), rule("unique_sym"), rule("option")),
    },
    sym: {
        doc: `Turn the name into an interned symbol.
See [''Symbol.for''](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Symbol/for).
.parent member_prefix_op`,
        def: op("operator", ":"),
        run: makeFormFunc(symImpl),
    },
    unique_sym: {
        doc: `Turns the name into an non-interned symbol.
See [''Symbol()''](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Symbol/Symbol), as opposed to [[sym]].
.parent member_prefix_op`,
        def: op("operator", "::"),
        run: makeFormFunc(uniqueSymImpl),
    },
    option: {
        doc: `Access a named option given by a parameter.
.parent member_prefix_op`,
        def: seq(op("operator", "."), lookahead(false, rule("number"))), // check to fix ".5" from parsing as an option
        run: makeFormFunc(optionImpl),
    },

    // atoms: number, string, regex, boolean, null, collection literal, quasiquote, parenthesized expression, name
    atom: {
        doc: `A literal expression, or an expression that can stand-in for a literal.
.parent primary`,
        def: alt(
            rule("number"),
            rule("string"),
            rule("regex"),
            rule("boolean"),
            rule("collection"),
            rule("quasiquote"),
            rule("reader_macro"),
            rule("par_exp"),
            rule("this"),
            rule("super_or_block"),
            rule("name"),
            rule("strong_block"),
        ),
    },
    number: {
        doc: `Number, in most widely-used notations.
.parent atom`,
        def: parseCombinator("int | float"),
    },
    int: {
        doc: `Integer literals.
Automatically upgraded to a BigInt if the value is too large for a plain number.
.parent number`,
        def: tag("number", alt(rule("hex"), rule("bin"), rule("dec"))),
        run: makeFormFunc(numberValue),
        literal: true,
    },
    float: {
        doc: `Floating-point number expression.
.parent number`,
        def: tag("number", alt(rule("exp"))),
        run: makeFormFunc(numberValue),
        literal: true,
    },
    hex: {
        doc: `Hexadecimal integer literal.
Starts with ''0x''. Case insensitive.
.parent int`,
        literal: true,
        def: seq(ignored(lit("0x")), cut(2), regex(/[a-f0-9]+/i)),
        pure: true,
        run: integerLiteral(16),
    },
    bin: {
        doc: `Binary integer literal.
Starts with ''0b''.
.parent int`,
        literal: true,
        def: seq(ignored(lit("0b")), cut(2), regex(/[01]+/i)),
        pure: true,
        run: integerLiteral(2),
    },
    dec: {
        doc: `Decimal integer literal.
Leading zeros are not allowed.
.parent int`,
        literal: true,
        def: regex(/(?!0\d)\d+/),
        pure: true,
        run: makeFormFunc(function* (ctx, node) {
            return integerValue(leafText(node), 10);
        }),
    },
    exp: {
        doc: `Floating point number in C's ''%e'' format.
Leading zeros are not allowed, but a leading decimal point is.
.parent float`,
        literal: true,
        def: regex(/((?!0\d)\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?/i),
        pure: true,
        run: makeFormFunc(function* (ctx, node) {
            return decimalValue(leafText(node));
        }),
    },
    string: {
        doc: `A string literal.
.parent atom`,
        def: parseCombinator("r_string | i_string"),
    },
    r_string: {
        doc: `A raw string.
No interpolation, and no special backslash escapes.
.parent string`,
        def: seq(
            ignored(tag("string", lit("'"))),
            cut(2),
            rep(false, rule("r_part")),
            ignored(tag("string", lit("'"))),
        ),
        run: makeFormFunc(stringValue),
        literal: true,
    },
    r_part: {
        doc: `A piece of a raw string.
.parent r_string`,
        def: alt(rule("r_escape"), rule("r_body")),
    },
    r_escape: {
        doc: `An escape in a raw string.
The character after the backslash, as it was written.
.parent r_part`,
        literal: true,
        def: tag("escape", regex(/\\./)),
        pure: true,
        run: makeFormFunc(function* (ctx, node) {
            return leafText(node).slice(1);
        }),
    },
    r_body: {
        doc: `A run of plain text inside a raw string.
.parent r_part`,
        literal: true,
        def: tag("string", regex(/[^'\\]+/)),
        pure: true,
        run: makeFormFunc(function* (ctx, node) {
            return leafText(node);
        }),
    },
    i_string: {
        doc: `A rich string.
.parent string`,
        def: seq(
            ignored(tag("string", lit('"'))),
            cut(2),
            rep(
                false,
                alt(
                    tag(
                        "escape",
                        seq(
                            ignored(regex(/\\(?!\()/)),
                            cut(2),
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
        doc: `An escape sequence in a rich string.
.parent i_string`,
        literal: true,
        def: alt(
            rule("i_known_escape"),
            rule("i_x_escape"),
            rule("i_u_escape"),
        ),
    },
    i_known_escape: {
        doc: `A single-character escape in a rich string
Such as \\n or \\t.
.parent i_escape`,
        literal: true,
        def: regex(/./),
        pure: true,
        run: knownEscape,
    },
    i_x_escape: {
        doc: `A two-digit hexadecimal character escape.
.parent i_escape`,
        literal: true,
        def: seq(ignored(lit("x")), cut(2), regex(/[0-9a-f]{2}/)),
        pure: true,
        run: hexEscape,
    },
    i_u_escape: {
        doc: `A unicode character escape
Four hex digits or a braced hex number.
.parent i_escape`,
        literal: true,
        def: seq(
            ignored(regex(/u/i)),
            alt(
                seq(
                    lookahead(true, regex(/[0-9a-f]/)),
                    cut(2),
                    regex(/[0-9a-f]{4}/i),
                ),
                seq(
                    ignored(lit("{")),
                    cut(2),
                    regex(/[0-9a-f]+/i),
                    ignored(lit("}")),
                ),
            ),
        ),
        pure: true,
        run: hexEscape,
    },
    i_interpolation: {
        doc: `An interpolation in a string.
The expressions are evaluated and their text spliced in.
.protocol str
.parent i_string`,
        def: seq(
            ignored(tag("escape", lit("\\("))),
            cut(2),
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
        doc: `A run of plain text inside a rich string.
.parent i_string`,
        literal: true,
        def: tag("string", regex(/[^"\\]+/)),
        pure: true,
        run: makeFormFunc(function* (ctx, node) {
            return leafText(node);
        }),
    },
    regex: {
        doc: `A regular expression literal.
Same syntax and flags as Javascript.
.parent atom`,
        def: tag(
            "regex",
            seq(
                ignored(lit("/")),
                regex(/(\[([^\]]|\\\])+\]|\\.|[^\\/\n])*/),
                ignored(lit("/")),
                regex(/[dgimsuvy]*/), // cSpell: ignore dgimsuvy
            ),
        ),
        run: makeFormFunc(regexValue),
    },
    boolean: {
        doc: `A boolean literal.
.parent atom`,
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
        doc: `The true literal.
.parent boolean`,
        def: kw(
            "boolean",
            "true",
            "True",
            "TRUE",
            "on",
            "On",
            "ON",
            "yes",
            "Yes",
            "YES",
        ),
        literal: true,
    },
    boolean_false: {
        doc: `The false literal.
.parent boolean`,
        def: kw(
            "boolean",
            "false",
            "False",
            "FALSE",
            "off",
            "Off",
            "OFF",
            "no",
            "No",
            "NO",
        ),
        literal: true,
    },
    collection: {
        doc: `A collection literal.
see [[rich_collection]]
.parent atom`,
        def: ssep(
            rule("blank"),
            op("punctuation", "["),
            cut(2),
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
        capture: makeCaptureFunc(collectionCapture),
    },
    ws_comma: {
        doc: `[[comma]] with surrounding whitespace.
.parent collection`,
        def: seq(rule("blank"), rule("comma"), rule("blank")),
    },
    empty_collection: {
        doc: `Empty collection literal.
.parent collection`,
        def: alt(rule("empty_list"), rule("empty_map")),
    },
    empty_list: {
        doc: `Inside of an empty list literal.
(nothing)
.parent empty_collection`,
        def: nothing(),
    },
    empty_map: {
        doc: `Inside of an empty map literal.
.parent empty_collection`,
        def: op("operator", ":"),
    },
    collection_item: {
        doc: `One item of a collection literal.
.parent collection`,
        def: altFirst(
            rule("collection_shorthand"),
            rule("kw_arg"),
            rule("splat_arg"),
            rule("expr"),
        ),
    },
    collection_shorthand: {
        doc: `Shorthanded map entry.
The quoted target's last member name is the key, and the target is the value: ''[\`name:]'' is ''[name: name]'', ''[\`foo.bar:]'' is ''[bar: foo.bar]'', and ''[\`@x:]'' is ''[x: @x]''.
In a destructuring pattern the same form binds the other way: ''let [\`@x:] = mapping'' assigns ''mapping.x'' to ''@x''.
This is the namesake of Backolon.
.parent collection`,
        def: ssep(
            rule("blank"),
            ignored(rule("quote")),
            alt(rule("indexing"), rule("par_exp")),
            op("operator", ":"),
            // Make sure this isn't a normal kw entry (where something is after the colon).
            ignored(
                lookahead(
                    true,
                    seq(
                        opt(rule("blank")),
                        alt(rule("comma"), op("punctuation", "]")),
                    ),
                ),
            ),
        ),
    },
    quasiquote: {
        doc: `Quasiquote template.
Returns a template Block holding the forms, with ''$'' [[unquote]]s evaluated and spliced in during construction of the block.
.parent atom`,
        def: tag(
            "quoted",
            ssep(
                rule("blank"),
                op("punctuation", "{"),
                cut(2),
                bind("guard", false, nothing(), rule("exprs")),
                op("punctuation", "}"),
            ),
        ),
        run: makeFormFunc(quasiquoteImpl),
    },
    par_exp: {
        doc: `A parenthesized expression.
Can contain multiple statements. Its value is the last expression's value, similar to [[do]].
.parent atom`,
        def: ssep(
            rule("blank"),
            op("punctuation", "("),
            cut(2),
            bind("guard", false, nothing(), rule("exprs")),
            op("punctuation", ")"),
        ),
        run: makeFormFunc(function* (ctx, node) {
            return new TailCall(node.children![0]!, ctx.env, ctx);
        }),
    },
    name: {
        doc: `An identifier.
Uses Unicode rules: XID_Start character or underscore, followed by XID_Continue characters or underscores.
.parent atom`,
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

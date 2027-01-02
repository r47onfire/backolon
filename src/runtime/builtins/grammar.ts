// TODO: this is a massive file and will only get longer. Is there any way to split it up???

import {
    defineGrammar,
    MixAction,
    opDefs,
    parseCombinator,
    walkCombinator,
} from "@r47onfire/nebula";
import { str } from "../../obj/protocol";
import { TailCall } from "../../obj/wrapper";
import { objectValues } from "../../utils";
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
        def: parseCombinator(";((/\\s*/ | comment)*)"),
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
        def: parseCombinator("#comment=(block_comment | line_comment)"),
    },
    block_comment: {
        doc: `A block comment.
Block comments nest.
.parent comment`,
        def: parseCombinator(
            '("##[[" (block_comment | (?!"##]]") /((?!##).)+|./s)* "##]]")',
        ),
    },
    line_comment: {
        doc: `A comment running to the end of the line.
.parent comment`,
        def: parseCombinator("/##(?!\\[\\[)[^\\n]*(\\n|$)/ | /^#![^\\n]*/"),
    },
    expr_sep: {
        doc: `A statement separator.
.parent blank`,
        def: parseCombinator(";((semi | nl | comment)+)"),
    },
    semi: {
        doc: `Semicolon
.parent expr_sep`,
        def: parseCombinator('~punctuation=";"'),
    },
    nl: {
        doc: `Newline
.parent expr_sep`,
        def: parseCombinator('"\\n"'),
    },
    comma: {
        doc: `Comma
.parent expr_sep`,
        def: parseCombinator('~punctuation=","'),
    },
    exprs: {
        doc: `A sequence of expressions separated by [[expr_sep]].
Its value is the last expression's value, or null when there are no expressions.`,
        def: parseCombinator("((expr_sep? blank? ;@guard:() expr)* expr_sep?)"),
        run: exprsImpl,
    },
    next_expr: {
        doc: `Zero or one expression.
The module loader parses and evaluates one statement at a time with this rule, so a ''use()'' call can change the grammar for the statements after it.
.parent exprs`,
        // nonempty: a round must consume something, so unparseable text
        // error-recovers into a BAD node instead of being silently
        // dropped; a trailing empty statement evaluates to Ellipsis
        def: parseCombinator("(+expr_sep? blank? ;@guard:() expr?)"),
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
        def: parseCombinator(
            `strong_block | let | if | while | for | trycatch | with | fn | always`,
        ),
    },
    strong_block: {
        doc: `A block expression that can only be a standalone construct, never an implicit-call argument or an operator operand.
Currently the only member is ''do''.
.parent block_expr`,
        def: parseCombinator("(do |)"),
    },
    let: {
        doc: `Declares bindings.
Without an ''in'', the bindings go into the current scope. With ''in'' (and a body), they are scoped to the body.
A bare name is initialized with null.
The left side may be a destructuring pattern.
A parenthesized name before the bindings makes it a named let: that name is a recursive loop function over the bindings.
.parent block_expr`,
        // commit: `let = 5` is a syntax error, not an assignment to a
        // variable named let
        def: parseCombinator(
            'blank@(%keyword="let" !2 (let_loop_block | let_block | simple_let))',
        ),
        run: makeFormFunc(function* (ctx, node) {
            return new TailCall(node.children[0]!, ctx.scope, ctx);
        }),
    },
    // add a blank node before to prevent the single rule wrapped from being elided
    simple_let: {
        doc: `Declares the bindings in the current scope.
Evaluates to the last binding's value; ''export let ...'' exports everything declared.
.parent let`,
        def: parseCombinator("(;() let_header)"),
        run: makeFormFunc(simpleLetImpl),
    },
    let_header: {
        doc: `The bindings of a let, up to the ''in'' or the end of the statement.
.parent let`,
        def: parseCombinator('&+guard=(?!%keyword="in")->let_bindings'),
    },
    let_bindings: {
        doc: `The comma-separated bindings of a let.
.parent let_header`,
        def: parseCombinator(
            `;(blank_sameline? comma blank_sameline?).(;@guard:() (?!strong_block) let_binding)+`,
        ),
    },
    let_binding: {
        doc: `One let binding.
A name or destructuring pattern, with an optional initial value.
Without a value it starts as null.
.parent let_bindings`,
        // a destructuring pattern: any expression that cannot
        // start with a name.
        // One level up from assignment so it can't inadvertently
        // steal the = away from let.
        def: parseCombinator(
            "<binary_op(name, >let_assign_op, (name || ternary), expr, ())>",
        ),
    },
    let_assign_op: {
        doc: `The ''='' of a let binding.
.parent let_binding`,
        def: parseCombinator("(normal_assign |)"),
    },
    let_block: {
        doc: `A let with a scope block.
The bindings are scoped to the body, whose value is the let's value.
.parent let`,
        // no sep here!
        def: parseCombinator(
            'blank@(let_header, %keyword="in" <body_exprs(%keyword="end", ())>)',
        ),
        run: makeFormFunc(letBlockImpl),
    },
    let_loop_block: {
        doc: `A named let
The parenthesized name is bound to a recursive function over the bindings, so calling it loops.
.parent let`,
        def: parseCombinator(
            'blank@(~punctuation="(" name ~punctuation=")" let_block)',
        ),
        run: makeFormFunc(letLoopImpl),
    },
    if: {
        doc: `A conditional, as a block form.
The ''then'' or ''else'' is optional.
The value is the taken branch's value, or null when no branch is taken.
.parent block_expr`,
        def: parseCombinator(
            'blank@(%keyword="if", &+guard=(?!%keyword="then")->expr blank? ' +
                ';(%keyword="then"?) (if_else || if_no_else))',
        ),
        run: makeFormFunc(ifImpl),
    },
    if_else: {
        doc: `The then/else part of an if with an else branch.
.parent if`,
        def: parseCombinator(
            '(<body_exprs(%keyword="else"/"end", (|))> blank %keyword="else" ' +
                '<body_exprs(%keyword="end", ())>)',
        ),
    },
    if_no_else: {
        doc: `The body of an if with no else branch.
.parent if`,
        def: parseCombinator('(<body_exprs(%keyword="end", ())>,)'),
    },
    while: {
        doc: `Repeats the body while the condition is truthy.
The loop's value is the last body value, the break value, or null if the body never ran.
.parent block_expr
.injected break(value) - exits the loop with the given value
.injected continue() - skips the rest of this iteration and goes to the next loop`,
        def: parseCombinator(
            'blank@(%keyword="while", blank expr <body_exprs(%keyword="end", ' +
                "())>)",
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
        def: parseCombinator(
            'blank@(%keyword="for", blank assignment <body_exprs(%keyword="end", ' +
                "())>)",
        ),
        run: makeFormFunc(forImpl),
    },
    trycatch: {
        doc: `Runs the guarded body, and handles errors.
''catch'' blocks handle matched errors; the ''else'' block run when no error occurred; the ''finally'' block always runs at the end whether there was an error or not.
.parent block_expr`,
        def: parseCombinator(
            'blank@(%keyword="try", trycatch_guarded !2 trycatch_handler* ' +
                'trycatch_else? trycatch_finally? ;((blank %keyword="end")?))',
        ),
        run: makeFormFunc(trycatchImpl),
    },
    trycatch_guarded: {
        doc: `The guarded body of a try, up to the first catch, else, finally, or end.
.parent trycatch`,
        def: parseCombinator(
            '<body_exprs(%keyword="catch"/"finally"/"else"/"end", (|))>',
        ),
    },
    trycatch_handler: {
        doc: `One catch handler of a try.
The guard expression looks like ''name = class''; if the error thrown is an instance of ''class'', then the value will be bound to ''name'' within the handler block.
The name binding is optional.
.parent trycatch
.injected resume(value) - Resumes the error value with a `,
        def: parseCombinator(
            '(blank %keyword="catch" blank ' +
                '&+guard=(?!%keyword="catch"/"finally"/"else"/"end")->expr ' +
                '<body_exprs(%keyword="catch"/"finally"/"else"/"end", (|))>)',
        ),
    },
    trycatch_else: {
        doc: `The else body of a try.
Runs when the guarded body did not raise an error.
.parent trycatch`,
        def: parseCombinator(
            '(blank %keyword="else" <body_exprs(%keyword="finally"/"end", (|))>)',
        ),
    },
    trycatch_finally: {
        doc: `The finally body of a try.
Run whenever the try finishes, error or not.
.parent trycatch`,
        def: parseCombinator(
            '(blank %keyword="finally" <body_exprs(%keyword="end", (|))>)',
        ),
    },
    with: {
        doc: `A context manager block.
The value given as the manager has ''__enter__()'' called before the body and ''__exit__()'' after, however the body finishes. Naming a target binds ''__enter__'''s result to it. ''__exit__'' returning truthy suppresses an error from the body; falsy lets an outer handler resume back into the body.
.parent block_expr`,
        def: parseCombinator(
            'blank@(%keyword="with", expr <body_exprs(%keyword="end", ())>)',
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
        def: parseCombinator(
            'blank@(%keyword="fn", ~punctuation="(", !2, param_args, ' +
                '~punctuation=")" <body_exprs(%keyword="end", ())>)',
        ),
        run: makeFormFunc(fnImpl),
    },
    always: {
        doc: `A reactive block.
The body re-runs whenever one of the watched names is assigned a new value.
Syntax inspired by Verilog.
.parent block_expr`,
        def: parseCombinator(
            'blank@(%keyword="always", !2 ;#keyword="@" !2 par_exp ' +
                '<body_exprs(%keyword="end", ())>)',
        ),
        run: makeFormFunc(alwaysImpl),
    },
    do: {
        doc: `A generic block
A sequence of statements as one expression, whose value is the last expression's value.
.parent strong_block`,
        def: parseCombinator(
            'blank@(%keyword="do"/"begin" <body_exprs(%keyword="end", ())>)',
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
        // While parsing the body, an inner block's
        // same-line body may only claim an end marker
        // on its own line (see the consume below, which
        // sits outside this bind and so uses the
        // enclosing body's separator, or any-line at
        // the outermost level).
        // A `;` with another statement after it on the
        // same line continues the body
        // A same-line body is self-delimiting: nested
        // inside another body, only an end marker on
        // the same line closes it -- an end on a later
        // line belongs to the enclosing block
        def: parseCombinator(
            "&guard=(?!$end)->(blank_sameline &end_sep=blank_sameline->(;@guard:() expr) " +
                ";(?!blank_sameline? semi blank_sameline? expr) " +
                ";(?($consume) (@end_sep:blank? $end)? // ()) || " +
                "&end_sep=blank_sameline->exprs ;(?($consume) (blank $end)? // ()))",
        ),
        run: makeFormFunc(bodyExprsImpl),
    },
    simple_expr: {
        doc: `A non-block expression.
Typically composed of binary operators.
.parent expr`,
        def: parseCombinator("<cascade(pipe)>"),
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
        def: parseCombinator("<(blank@($lhs $op ;$guard !2 $rhs)) | $nomatch"),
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
        def: parseCombinator(
            `($operand (blank? cascade_op blank? ;(?=member) !2 &assign_rhs=(block_expr || pipe)->$operand)+) | $operand`,
        ),
        run: makeFormFunc(cascadeImpl),
    },
    cascade_op: {
        doc: `A cascade operator.
.parent cascade`,
        def: parseCombinator("up_dot_null | up_dot"),
    },
    up_dot: {
        doc: `Normal cascade operator.
.parent cascade_op`,
        def: parseCombinator('~operator=".."'),
    },
    up_dot_null: {
        doc: `Null-aware cascade operator.
.parent cascade_op`,
        def: parseCombinator('~operator="?.."'),
    },

    // left associative
    pipe: {
        doc: `Piping values through expressions.
The right side is evaluated with ''it'' bound to the left side's value (per element, for the collection forms).
.parent simple_expr
.operator binary
..associativity left
..parent implicit_call`,
        def: parseCombinator(
            "<binary_op(implicit_call, >pipe_op, pipe, implicit_call, ())>",
        ),
    },
    pipe_op: {
        doc: `A pipe operator.
.parent pipe`,
        def: parseCombinator(
            "normal_pipe | filter_pipe | map_pipe | reduce_pipe",
        ),
    },
    normal_pipe: {
        doc: `Simple pipe.
Evaluates the right side with ''it'' bound to the left side's value.
.parent pipe_op`,
        def: parseCombinator('~operator="|>"'),
        run: makeFormFunc(normalPipeImpl),
    },
    filter_pipe: {
        doc: `Filter pipe.
Keeps the elements the right side, evaluated with ''it'' bound to each element, is truthy for.
.parent pipe_op`,
        def: parseCombinator('~operator="|?>"'),
        run: makeFormFunc(filterPipeImpl),
    },
    map_pipe: {
        doc: `Map pipe.
Evaluates the right side with ''it'' bound to each element, collecting the results into a new list.
.parent pipe_op`,
        def: parseCombinator('~operator="|*>"'),
        run: makeFormFunc(mapPipeImpl),
    },
    reduce_pipe: {
        doc: `Reduce pipe.
Folds the elements into an accumulator starting at the seed, evaluating the right side with ''_'' as the accumulator and ''it'' as each element.
.parent pipe_op`,
        def: parseCombinator(
            '(~operator="|+>" !2 ~punctuation="[" &guard=()->exprs ' +
                '~punctuation="]")',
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
        def: parseCombinator("$form"),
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
        def: parseCombinator("$form"),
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
        def: parseCombinator("$form"),
        run: makeFormFunc(constructImpl),
    },
    args: {
        doc: `Common argument list node type for call expressions.
.renamingtrampoline
.parent explicit_args`,
        params: ["form"],
        def: parseCombinator("$form"),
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
        def: parseCombinator(
            "<call((blank_sameline@(assign_rev [(+implicit_args)]) | " +
                "assign_rev))>",
        ),
    },
    implicit_args: {
        doc: `Arguments for an implicit call.
.renamedto args
.parent implicit_call`,
        params: ["first", "rest"],
        // can't use joined() here since the first and second are different + there are lookahead assertions!
        def: parseCombinator(
            "<args((;@guard:() (?!strong_block) $first:(block_expr || kw_arg || " +
                "splat_arg || <cascade(implicit_call)>) (;(blank_sameline? comma " +
                "blank_sameline?) (?!strong_block) ;@guard:() $rest:(block_expr || " +
                "kw_arg || splat_arg || <cascade(implicit_call)> || empty_arg))*))>",
        ),
    },
    empty_arg: {
        doc: `An omitted argument between two commas.
Forces the default expression to be used.
.parent args`,
        def: parseCombinator("(() (?=comma))"), // only between commas
    },

    // only valid as a direct argument to a call or collection
    kw_arg: {
        doc: `A keyword-value pair.
A keyword argument to a function call, or a value entry in a collection literal.
Only valid as a direct argument or collection item.
A bare name on the left is the key itself, as a string, and is not evaluated; anything else on the left is a computed key, evaluated like any expression -- so '':foo: 1'' keys by the interned symbol, ''(k): 1'' by whatever ''k'' holds, and ''6: 1'' by the string ''"6"''. A computed key that is neither a string nor a symbol is ''__str__''ified.
.parent implicit_args`,
        def: parseCombinator(
            "<(blank@((member | quote_prefix | member_prefix) >kw_arg_op expr))",
        ),
    },
    kw_arg_op: {
        doc: `Separators for keyword arguments.
.parent kw_arg`,
        def: parseCombinator("(<kw> |)"),
    },
    kw: {
        doc: `The colon separating a keyword argument's name from its value.
.parent kw_arg_op`,
        def: parseCombinator('~operator=":"'),
    },
    // only valid as a direct argument to a call or collection
    splat_arg: {
        doc: `Spread argument marker.
Only valid as a direct argument or collection item.
.parent implicit_args`,
        def: parseCombinator("<(blank@(>(splat | splat_kw) !2 factor))"),
    },
    splat: {
        doc: `Spread of iterable into positional arguments.
.parent splat_arg`,
        def: parseCombinator('~operator="..."'),
    },
    splat_kw: {
        doc: `Spread of mapping into keyword arguments.
.parent splat_arg`,
        def: parseCombinator('~operator="...:"'),
    },

    // left associative
    assign_rev: {
        doc: `Transposed assignment.
Assigns the left side's value to the target on the right.
.parent simple_expr
.operator binary
..associativity left
..parent assignment`,
        def: parseCombinator(
            "<binary_op(assignment, >assign_rev_op, assign_rev, assignment, ())>",
        ),
    },
    assign_rev_op: {
        doc: `Valid operators for transposed assignment.
.parent assign_rev`,
        def: parseCombinator("(arrow |)"),
    },
    arrow: {
        doc: `The reverse assignment operator.
''value -> target'' assigns value to target.
.parent assign_rev_op`,
        def: parseCombinator('~operator="->"'),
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
        def: parseCombinator(
            "<binary_op(ternary, >assign_op, ternary, @assign_rhs:expr, ())>",
        ),
    },
    assign_op: {
        doc: `An assignment operator, plain or augmented.
.parent assignment`,
        def: parseCombinator(
            "old_assign | logical_and_assign | logical_or_assign | bitwise_and_assign | " +
                "bitwise_or_assign | bitwise_xor_assign | shift_left_assign | " +
                "shift_right_assign | add_assign | sub_assign | mul_assign | " +
                "div_assign | mod_assign | format_assign | pow_assign | normal_assign",
        ),
    },
    old_assign: {
        doc: `Assignment evaluating to the original value of the target before it was assigned.
.protocol set
.parent assign_op`,
        def: parseCombinator('~operator="<-"'),
        run: makeFormFunc(oldAssignmentImpl),
    },
    normal_assign: {
        doc: `Assignment evaluating to the new value being assigned.
.protocol set
.parent assign_op`,
        def: parseCombinator('~operator="="'),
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
        def: parseCombinator("(;logical_and ;normal_assign)"),
        run: makeAugmentedAssignment("&&"),
    },
    logical_or_assign: {
        doc: `Logical or assignment, short-circuiting.
In ''a ||= b'', if a is falsy, evaluates b and assigns the result to a.
.parent assign_op`,
        def: parseCombinator("(;logical_or ;normal_assign)"),
        run: makeAugmentedAssignment("||"),
    },
    bitwise_and_assign: {
        doc: `Augmented assignment with bitwise and.
.protocol iand
.parent assign_op`,
        def: parseCombinator("(;bitwise_and ;normal_assign)"),
        run: makeAugmentedAssignment("and"),
    },
    bitwise_or_assign: {
        doc: `Augmented assignment with bitwise or.
.protocol ior
.parent assign_op`,
        def: parseCombinator("(;bitwise_or ;normal_assign)"),
        run: makeAugmentedAssignment("or"),
    },
    bitwise_xor_assign: {
        doc: `Augmented assignment with bitwise xor.
.protocol ixor
.parent assign_op`,
        def: parseCombinator("(;bitwise_xor ;normal_assign)"),
        run: makeAugmentedAssignment("xor"),
    },
    shift_left_assign: {
        doc: `Augmented assignment with shift left.
.protocol ishl
.parent assign_op`,
        def: parseCombinator("(;shift_left ;normal_assign)"),
        run: makeAugmentedAssignment("shl"),
    },
    shift_right_assign: {
        doc: `Augmented assignment with shift right.
.protocol ishr
.parent assign_op`,
        def: parseCombinator("(;shift_right ;normal_assign)"),
        run: makeAugmentedAssignment("shr"),
    },
    add_assign: {
        doc: `Augmented assignment with addition.
.protocol iadd
.parent assign_op`,
        def: parseCombinator("(;add ;normal_assign)"),
        run: makeAugmentedAssignment("add"),
    },
    sub_assign: {
        doc: `Augmented assignment with subtraction.
.protocol isub
.parent assign_op`,
        def: parseCombinator("(;sub ;normal_assign)"),
        run: makeAugmentedAssignment("sub"),
    },
    mul_assign: {
        doc: `Augmented assignment with multiplication.
.protocol imul
.parent assign_op`,
        def: parseCombinator("(;mul ;normal_assign)"),
        run: makeAugmentedAssignment("mul"),
    },
    div_assign: {
        doc: `Augmented assignment with division.
.protocol idiv
.parent assign_op`,
        def: parseCombinator("(;div ;normal_assign)"),
        run: makeAugmentedAssignment("div"),
    },
    mod_assign: {
        doc: `Augmented assignment with modulo.
.protocol imod
.parent assign_op`,
        def: parseCombinator("(;mod ;normal_assign)"),
        run: makeAugmentedAssignment("mod"),
    },
    format_assign: {
        doc: `Augmented assignment with string formatting.
.protocol iformat
.parent assign_op`,
        def: parseCombinator("(;format ;normal_assign)"),
        run: makeAugmentedAssignment("format"),
    },
    pow_assign: {
        doc: `Augmented assignment with exponentiation.
.protocol ipow
.parent assign_op`,
        def: parseCombinator("(;pow ;normal_assign)"),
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
        def: parseCombinator(
            'blank@(logical ~operator="?" !2 (block_expr || assignment) !2 ' +
                '~operator=":" (block_expr || ternary)) | logical',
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
        def: parseCombinator(
            "<binary_op(comparison, >logical_op, logical, comparison, " +
                "(?!assign_op))>",
        ),
    },
    logical_op: {
        doc: `A logical operator.
.parent logical`,
        def: parseCombinator("logical_and | logical_or"),
    },
    logical_and: {
        doc: `Logical and.
The right side is evaluated only when the left is truthy, and the result is the deciding operand.
.parent logical_op`,
        def: parseCombinator('~operator="&&" | %operator="and"'),
        run: makeLogicalMethod(true),
    },
    logical_or: {
        doc: `Logical or.
The right side is evaluated only when the left is falsy, and the result is the deciding operand.
.parent logical_op`,
        def: parseCombinator('~operator="||" | %operator="or"'),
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
        def: parseCombinator(
            "(blank? comparison_op blank?).predicate+2 | predicate",
        ),
        run: makeFormFunc(comparisonImpl),
    },
    comparison_op: {
        doc: `A comparison operator.
.parent comparison`,
        def: parseCombinator("equal | not_equal | lte | gte | less | greater"),
    },
    equal: {
        doc: `Equality.
.protocol eq
.parent comparison_op`,
        def: parseCombinator('~operator="=="'),
    },
    not_equal: {
        doc: `Inequality.
.protocol ne
.parent comparison_op`,
        def: parseCombinator('~operator="!="'),
    },
    lte: {
        doc: `Less than or equal.
.protocol le
.parent comparison_op`,
        def: parseCombinator('~operator="<="'),
    },
    gte: {
        doc: `Greater than or equal.
.protocol ge
.parent comparison_op`,
        def: parseCombinator('~operator=">="'),
    },
    less: {
        doc: `Less than.
.protocol lt
.parent comparison_op`,
        def: parseCombinator('~operator="<"'),
    },
    greater: {
        doc: `Greater than.
.protocol gt
.parent comparison_op`,
        def: parseCombinator('~operator=">"'),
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
        def: parseCombinator(
            "<binary_op(containment, >predicate_op, predicate, postfix, " +
                "(?!assign_op))>",
        ),
    },
    predicate_op: {
        doc: `A predicate operator.
.parent predicate`,
        def: parseCombinator("normal_predicate | inverted_predicate"),
    },
    normal_predicate: {
        doc: `Normal predicate operator.
.parent predicate_op`,
        def: parseCombinator('%operator="is"'),
        run: makeFormFunc(normalPredicateImpl),
    },
    inverted_predicate: {
        doc: `Negated predicate operator.
.parent predicate_op`,
        def: parseCombinator('blank@(%operator="is" %operator="not")'),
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
        def: parseCombinator(
            "<binary_op(bitwise, >containment_op, bitwise, bitwise, ())>",
        ),
    },
    containment_op: {
        doc: `A containment operator.
.parent containment`,
        def: parseCombinator("needle_in_haystack | haystack_has_needle"),
    },
    needle_in_haystack: {
        doc: `The containment operator, needle first.
Whether the left side is contained in the right side.
.protocol contains
.parent containment_op`,
        def: parseCombinator('~operator="<:" | (;@guard:() %operator="in")'),
        run: makeFormFunc(needleInHaystackImpl),
    },
    haystack_has_needle: {
        doc: `The containment operator, haystack first.
Whether the right side is contained in the left side.
.protocol contains
.parent containment_op`,
        def: parseCombinator('~operator=":>" | %operator="has"'),
        run: makeFormFunc(haystackHasNeedleImpl),
    },

    // left associative
    bitwise: {
        doc: `Bitwise operations.
.parent simple_expr
.operator binary
..associativity left
..parent bitshift`,
        def: parseCombinator(
            "<binary_op(bitshift, >bitwise_op, bitwise, bitshift, (?!assign_op))>",
        ),
    },
    bitwise_op: {
        doc: `A bitwise operator.
.parent bitwise`,
        def: parseCombinator("bitwise_and | bitwise_or | bitwise_xor"),
    },
    bitwise_and: {
        doc: `Bitwise and.
.protocol and
.parent bitwise_op`,
        def: parseCombinator('~operator="&"'),
        run: makeBinaryMethod("and"),
    },
    bitwise_or: {
        doc: `Bitwise or.
.protocol or
.parent bitwise_op`,
        def: parseCombinator('~operator="|"'),
        run: makeBinaryMethod("or"),
    },
    bitwise_xor: {
        doc: `Bitwise xor.
.protocol xor
.parent bitwise_op`,
        def: parseCombinator('~operator="^"'),
        run: makeBinaryMethod("xor"),
    },

    // left associative
    bitshift: {
        doc: `Bit shift expression.
.parent simple_expr
.operator binary
..associativity left
..parent sum`,
        def: parseCombinator(
            "<binary_op(sum, >bitshift_op, bitshift, sum, (?!assign_op))>",
        ),
    },
    bitshift_op: {
        doc: `A shift operator.
.parent bitshift`,
        def: parseCombinator("shift_left | shift_right"),
    },
    shift_left: {
        doc: `Shift left.
.protocol shl
.parent bitshift_op`,
        def: parseCombinator('~operator="<<"'),
        run: makeBinaryMethod("shl"),
    },
    shift_right: {
        doc: `Shift right.
.protocol shr
.parent bitshift_op`,
        def: parseCombinator('~operator=">>"'),
        run: makeBinaryMethod("shr"),
    },

    // left associative
    sum: {
        doc: `Addition and subtraction.
.parent simple_expr
.operator binary
..associativity left
..parent term`,
        def: parseCombinator(
            "<binary_op(term, >sum_op, sum, term, (?!assign_op))>",
        ),
    },
    sum_op: {
        doc: `An addition or subtraction operator.
.parent sum`,
        def: parseCombinator("add | sub"),
    },
    add: {
        doc: `Add.
.protocol add
.parent sum_op`,
        def: parseCombinator('~operator="+"'),
        run: makeBinaryMethod("add"),
    },
    sub: {
        doc: `Subtract.
.protocol sub
.parent sum_op`,
        def: parseCombinator('~operator="-"'),
        run: makeBinaryMethod("sub"),
    },

    // left associative
    term: {
        doc: `Multiplication and friends.
.parent simple_expr
.operator binary
..associativity left
..parent factor`,
        def: parseCombinator(
            "<binary_op(factor, >term_op, term, factor, (?!assign_op))>",
        ),
    },
    term_op: {
        doc: `A term-level operator.
.parent term`,
        def: parseCombinator("mul | div | mod | format | matmul"),
    },
    mul: {
        doc: `Multiply.
.protocol mul
.parent term_op`,
        def: parseCombinator('~operator="*"'),
        run: makeBinaryMethod("mul"),
    },
    div: {
        doc: `Divide.
.protocol div
.parent term_op`,
        def: parseCombinator('~operator="/"'),
        run: makeBinaryMethod("div"),
    },
    mod: {
        doc: `Modulo.
.protocol mod
.parent term_op`,
        def: parseCombinator('~operator="%"'),
        run: makeBinaryMethod("mod"),
    },
    format: {
        doc: `The string formatting operator.
.protocol format
.parent term_op`,
        def: parseCombinator('~operator="%%"'),
        run: makeBinaryMethod("format"),
    },
    matmul: {
        doc: `The matrix multiplication operator.
.protocol matmul
.parent term_op`,
        def: parseCombinator('~operator="@"'),
        run: makeBinaryMethod("matmul"),
    },

    // right associative
    factor: {
        doc: `Exponentiation.
.parent simple_expr
.operator binary
..associativity right
..parent postfix`,
        def: parseCombinator(
            "<binary_op(postfix, >factor_op, postfix, factor, (?!assign_op))>",
        ),
    },
    factor_op: {
        doc: `Operators at exponentiation level.
.parent factor`,
        def: parseCombinator("(pow |)"),
    },
    pow: {
        doc: `Exponentiation.
.protocol pow
.parent factor_op`,
        def: parseCombinator('~operator="**"'),
        run: makeBinaryMethod("pow"),
    },

    // postfix: a call binds to a whole indexing chain, so calls and
    // indexing are one left-associative level entered through here
    postfix: {
        doc: `Postfix operations.
.parent simple_expr`,
        def: parseCombinator(
            "explicit_call || null_call || construct_call || indexing",
        ),
    },
    explicit_call: {
        doc: `Normal function call with parentheses.
.renamedto call
.parent postfix`,
        def: parseCombinator("<call_ish(<call(())>)>"),
    },
    null_call: {
        doc: `Null-aware function call.
.renamedto maybe_call
When the callee is nullish, the arguments are not evaluated and the result is the nullish value.
.parent postfix`,
        // (seq to keep null_dot from causing the output node from being called null_dot instead of maybe_call)
        def: parseCombinator("<call_ish(<maybe_call((null_dot,))>)>"),
    },
    construct_call: {
        doc: `Call a constructor.
Constructs an instance of the callee.
.renamedto construct
.parent postfix`,
        def: parseCombinator('<call_ish(<construct(~punctuation="::")>)>'),
    },
    call_ish: {
        doc: `Parameterized rule to implement forms that look like an explicit function call.
.parent postfix
.param sep - What to parse in between the callee and parenthesized arguments list.`,
        params: ["sep"],
        def: parseCombinator(
            '<(blank@(postfix >$sep ~punctuation="(" !2 explicit_args ' +
                '~punctuation=")"))',
        ),
    },
    explicit_args: {
        doc: `Parenthesized arguments list.
.renamedto args
.parent call_ish`,
        // empty args
        def: parseCombinator(
            "<args((&guard=()->(;ws_comma.(kw_arg || splat_arg || expr || " +
                "empty_arg)+t) | (,)))>",
        ),
    },
    param_args: {
        doc: `Parenthesized parameter list of a [[fn]].
Like [[explicit_args]], plus [[pattern_options]] so a destructuring or ''@member'' parameter can declare enum options.
.renamedto args
.parent fn`,
        // empty args
        def: parseCombinator(
            "<args((&guard=()->(;ws_comma.(kw_arg || pattern_options || " +
                "splat_arg || expr || empty_arg)+t) | (,)))>",
        ),
    },
    pattern_options: {
        doc: `Enum options for a destructuring or ''@member'' parameter: ''[a, b]: [options]'' or ''@x: [options]'', optionally with a default (''= value'').
Only valid in a [[fn]] parameter list; see [[fn]].
.parent param_args`,
        def: parseCombinator("<(blank@((collection | this) >kw_arg_op expr))"),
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
        // one `.member` / `?.member` step of the chain. A
        // computed key (a parenthesized form) may only follow
        // a plain dot: after a null dot, a parenthesized form
        // is a maybe-call's argument list instead (`a?.(args)`
        // calls a), so the chain stops there and the postfix
        // rules get to claim it.
        def: parseCombinator(
            `(postfix (blank? dot blank? !2 member | blank? null_dot blank? !2 static_member)+) | primary`,
        ),
        run: makeFormFunc(indexingValue),
    },
    dot: {
        doc: `Normal member access.
.parent indexing`,
        def: parseCombinator('~operator="."'),
    },
    null_dot: {
        doc: `Null-aware member access.
The rest of the chain is skipped when the value is nullish.
.parent indexing`,
        def: parseCombinator('~operator="?."'),
    },

    // what may follow a dot: a static key, an index, or a computed key
    member: {
        doc: `Valid expression after a single [[dot]] in an [[indexing]] chain.
.parent indexing`,
        def: parseCombinator("static_member | par_exp"),
    },

    // what may follow a null dot: a static key or an index only
    static_member: {
        doc: `Valid expression after a single [[null_dot]] in an [[indexing]] chain.
.parent member`,
        def: parseCombinator("name | int"),
    },

    // primary: unary operators or atom
    primary: {
        doc: `Tightly binding operators and literals.
.parent simple_expr`,
        def: parseCombinator("unary | atom"),
    },

    // these are all prefix unary
    unary: {
        doc: `A prefix unary expression.
.parent primary`,
        def: parseCombinator("member_prefix | func_prefix"),
    },
    func_prefix: {
        doc: `Prefix operator applied to an expression.
.parent unary
.operator unary
..associativity right
..parent factor`,
        def: parseCombinator("<(blank@(>func_prefix_op !2 factor))"),
    },
    member_prefix: {
        doc: `Prefixed name special forms: '':name'', ''::name'', ''.name''.
The member must be adjacent to the prefix -- no space after the '':'', ''::'', or ''.'' -- so '': fn'' is a ternary colon followed by a [[name]] or [[fn]], not a symbol, and ''a: 1'' outside an argument or collection item position does not parse as a call with a symbol argument. (''@name'' is adjacent the same way; see [[this]].)
.parent unary
.operator unary
..associativity right
..parent primary`,
        // Check for space first and skip the rule without cutting if so
        def: parseCombinator(
            "<(>member_prefix_op (?!blank_required) !2 member)",
        ),
    },
    quote_prefix: {
        doc: `Hardcoded quoted expression.
See [[quote]].
.parent kw_arg`,
        def: parseCombinator("<(blank@(>quote !2 member))"),
    },
    func_prefix_op: {
        doc: `A prefix operator that applies to an expression.
.parent func_prefix`,
        def: parseCombinator(
            "length" +
                " | rich_collection" +
                " | negate" +
                " | abs" +
                " | not" +
                " | bit_not" +
                " | quote" +
                " | unquote" +
                " | unquote_splicing" +
                " | ref" +
                " | deref",
        ),
    },
    length: {
        doc: `Length of a collection.
.protocol len
.parent func_prefix_op`,
        def: parseCombinator('~operator="#"'),
        run: makeFormFunc(lengthImpl),
    },
    rich_collection: {
        doc: `Rich collection.
Transforms a list or object into a [[Set#core:builtins.__grammar__.rich_collection]] or [[Map#core:builtins.__grammar__.rich_collection]] respectively.
.parent func_prefix_op`,
        def: parseCombinator('~operator="%"'),
        run: makeFormFunc(richCollectionImpl),
    },
    negate: {
        doc: `Unary negation.
.protocol neg
.parent func_prefix_op`,
        def: parseCombinator('~operator="-"'),
        run: makeFormFunc(negateImpl),
    },
    abs: {
        doc: `Unary absolute value.
.protocol abs
.parent func_prefix_op`,
        def: parseCombinator('~operator="+"'),
        run: makeFormFunc(posImpl),
    },
    not: {
        doc: `Logical negation.
Returns the inverse of the value's reported truthiness value.
.protocol bool
.parent func_prefix_op`,
        def: parseCombinator('~operator="!"'),
        run: makeFormFunc(notImpl),
    },
    bit_not: {
        doc: `Bitwise negation.
.protocol invert
.parent func_prefix_op`,
        def: parseCombinator('~operator="~"'),
        run: makeFormFunc(bitNotImpl),
    },
    quote: {
        doc: `Quoted expression.
A name quotes to its own text; anything else quotes to a Block holding the form, which evaluates it in the environment the quote was written in when called, rather than evaluating the form now.
.parent func_prefix_op`,
        def: parseCombinator('~operator="`"'),
        run: makeFormFunc(quoteImpl),
    },
    unquote: {
        doc: `Unquote (for inside a [[quasiquote]]).
The form is evaluated and its value spliced into the template.
.parent func_prefix_op`,
        def: parseCombinator('~operator="$"'),
        run: makeFormFunc(unquoteImpl),
    },
    unquote_splicing: {
        doc: `Unquote-splicing (for inside a [[quasiquote]]).
The form evaluates to a list of items, spliced into the template in place.
.parent func_prefix_op`,
        def: parseCombinator('~operator="$."'),
        run: makeFormFunc(unquoteSplicingImpl),
    },
    // never produced by parsing: the synthetic form an unquote's value is
    // embedded as, built by the template rewrite
    value: {
        doc: `Synthetic value for [[quasiquote]] templates.
Never produced by parsing.
.parent atom`,
        def: parseCombinator("()"),
        run: makeFormFunc(valueImpl),
    },

    reader_macro: {
        doc: `TeX-style reader macro.
''\\name'' followed by whatever syntax the macro's rule defines.
New reader macros should be added as an alternative of [[some_reader_macro]] of the form ''(;(%keyword="name") ...)'', with the ''...'' containing the actual grammar of what is to be parsed next (see [[register_reader_macro#core:grammar.register_reader_macro]]).
.parent atom`,
        def: parseCombinator('#reader_macro=(;"\\\\" some_reader_macro)'),
        run: makeFormFunc(readerMacroImpl),
    },
    some_reader_macro: {
        doc: `The registered reader macros, one alternative each.
By default, always fails, but other modules may add options.
.parent reader_macro`,
        def: parseCombinator('(^"unknown reader macro" ||)'),
        run: makeFormFunc(readerMacroImpl),
    },
    this: {
        doc: `This-reference.
Bare ''@'' is the receiver of the enclosing method itself; ''@name'' (no space after the ''@'', so ''@end'' is the member named end and ''@ end'' is bare ''@'' followed by the end keyword), ''@.name'' (spaces allowed around the dot), and ''@(key)'' are references to its members. Errors when there is no this. Infix ''@'' between two operands is [[matmul]], not this.
.parent atom`,
        // Adjacency is expressed by putting no blank rule between the
        // tokens: seq() matches its items back to back, unlike ssep().
        def: parseCombinator(
            '(~operator="@" (blank_sameline? option blank_sameline? member | ' +
                "par_exp | name)?)",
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
        def: parseCombinator(
            '(~operator="^" (blank_sameline? option blank_sameline? member | ' +
                "par_exp | name)?)",
        ),
        run: makeFormFunc(superOrBlockImpl),
    },
    ref: {
        doc: `Referencing operator.
Returns a reference to an assignable slot, such as a variable, member, or item.
It can be read, assigned, and deleted through the reference object.
.parent func_prefix_op`,
        def: parseCombinator('~operator="&"'),
        run: makeFormFunc(refImpl),
    },
    deref: {
        doc: `Dereference a reference.
Reads the value it points at.
.protocol get
.parent func_prefix_op`,
        def: parseCombinator('~operator="*"'),
        run: makeFormFunc(derefImpl),
    },

    member_prefix_op: {
        doc: `A prefix form that applies to literal name
.parent member_prefix`,
        def: parseCombinator("sym | unique_sym | option"),
    },
    sym: {
        doc: `Turn the name into an interned symbol.
See [''Symbol.for''](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Symbol/for).
.parent member_prefix_op`,
        def: parseCombinator('~operator=":"'),
        run: makeFormFunc(symImpl),
    },
    unique_sym: {
        doc: `Turns the name into an non-interned symbol.
See [''Symbol()''](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Symbol/Symbol), as opposed to [[sym]].
.parent member_prefix_op`,
        def: parseCombinator('~operator="::"'),
        run: makeFormFunc(uniqueSymImpl),
    },
    option: {
        doc: `Access a named option given by a parameter.
.parent member_prefix_op`,
        def: parseCombinator('(~operator="." (?!number))'), // check to fix ".5" from parsing as an option
        run: makeFormFunc(optionImpl),
    },

    // atoms: number, string, regex, boolean, null, collection literal, quasiquote, parenthesized expression, name
    atom: {
        doc: `A literal expression, or an expression that can stand-in for a literal.
.parent primary`,
        def: parseCombinator(
            "| number" +
                " | string" +
                " | <regex>" +
                " | boolean" +
                " | collection" +
                " | quasiquote" +
                " | reader_macro" +
                " | par_exp" +
                " | this" +
                " | super_or_block" +
                " | name" +
                " | strong_block",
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
        def: parseCombinator("#number=(hex | bin | dec)"),
        run: makeFormFunc(numberValue),
        literal: true,
    },
    float: {
        doc: `Floating-point number expression.
.parent number`,
        def: parseCombinator("#number=(exp |)"),
        run: makeFormFunc(numberValue),
        literal: true,
    },
    hex: {
        doc: `Hexadecimal integer literal.
Starts with ''0x''. Case insensitive.
.parent int`,
        literal: true,
        def: parseCombinator('(;"0x" !2 /[a-f0-9]+/i)'),
        pure: true,
        run: integerLiteral(16),
    },
    bin: {
        doc: `Binary integer literal.
Starts with ''0b''.
.parent int`,
        literal: true,
        def: parseCombinator('(;"0b" !2 /[01]+/i)'),
        pure: true,
        run: integerLiteral(2),
    },
    dec: {
        doc: `Decimal integer literal.
Leading zeros are not allowed.
.parent int`,
        literal: true,
        def: parseCombinator("/(?!0\\d)\\d+/"),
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
        def: parseCombinator(
            "/((?!0\\d)\\d+(\\.\\d*)?|\\.\\d+)(e[+-]?\\d+)?/i",
        ),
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
        def: parseCombinator('(;#string="\'" !2 r_part* ;#string="\'")'),
        run: makeFormFunc(stringValue),
        literal: true,
    },
    r_part: {
        doc: `A piece of a raw string.
.parent r_string`,
        def: parseCombinator("r_escape | r_body"),
    },
    r_escape: {
        doc: `An escape in a raw string.
The character after the backslash, as it was written.
.parent r_part`,
        literal: true,
        def: parseCombinator("#escape=/\\\\./"),
        pure: true,
        run: makeFormFunc(function* (ctx, node) {
            return leafText(node).slice(1);
        }),
    },
    r_body: {
        doc: `A run of plain text inside a raw string.
.parent r_part`,
        literal: true,
        def: parseCombinator("#string=/[^'\\\\]+/"),
        pure: true,
        run: makeFormFunc(function* (ctx, node) {
            return leafText(node);
        }),
    },
    i_string: {
        doc: `A rich string.
.parent string`,
        def: parseCombinator(
            "(" +
                ' ;#string="\\""' +
                " !2" +
                " (#escape=(;/\\\\(?!\\()/ !2 i_escape) | i_interpolation | i_body)*" +
                ' ;#string="\\""' +
                " )",
        ),
        run: makeFormFunc(stringValue),
        literal: true,
    },
    i_escape: {
        doc: `An escape sequence in a rich string.
.parent i_string`,
        literal: true,
        def: parseCombinator("i_known_escape | i_x_escape | i_u_escape"),
    },
    i_known_escape: {
        doc: `A single-character escape in a rich string
Such as \\n or \\t.
.parent i_escape`,
        literal: true,
        def: parseCombinator("/./"),
        pure: true,
        run: knownEscape,
    },
    i_x_escape: {
        doc: `A two-digit hexadecimal character escape.
.parent i_escape`,
        literal: true,
        def: parseCombinator('(;"x" !2 /[0-9a-f]{2}/)'),
        pure: true,
        run: hexEscape,
    },
    i_u_escape: {
        doc: `A unicode character escape
Four hex digits or a braced hex number.
.parent i_escape`,
        literal: true,
        def: parseCombinator(
            `(;/u/i ((?=/[0-9a-f]/) !2 /[0-9a-f]{4}/i | ;"{" !2 /[0-9a-f]+/i ;"}"))`,
        ),
        pure: true,
        run: hexEscape,
    },
    i_interpolation: {
        doc: `An interpolation in a string.
The expressions are evaluated and their text spliced in.
.protocol str
.parent i_string`,
        def: parseCombinator(
            '(;#escape="\\\\(" !2 &guard=()->exprs ;#escape=")")',
        ),
        run: makeFormFunc(function* (ctx, node) {
            const value = yield* ctx.task.eval(node.children![0]!, ctx, []);
            return yield* str(ctx, value);
        }),
    },
    i_body: {
        doc: `A run of plain text inside a rich string.
.parent i_string`,
        literal: true,
        def: parseCombinator('#string=/[^"\\\\]+/'),
        pure: true,
        run: makeFormFunc(function* (ctx, node) {
            return leafText(node);
        }),
    },
    regex: {
        doc: `A regular expression literal.
Same syntax and flags as Javascript.
.parent atom`,
        // cSpell: ignore dgimsuvy
        def: parseCombinator(
            `#regex=(;"/" /(\\[([^\\]]|\\\\\\])+\\]|\\\\.|[^\\\\/\\n])*/ ;"/" /[dgimsuvy]*/)`,
        ),
        run: makeFormFunc(regexValue),
    },
    boolean: {
        doc: `A boolean literal.
.parent atom`,
        def: parseCombinator("(;() (boolean_true | boolean_false))"),
        run: makeFormFunc(function* (ctx, node) {
            return node.children![0]!.type === "boolean_true";
        }),
        literal: true,
    },
    boolean_true: {
        doc: `The true literal.
.parent boolean`,
        def: parseCombinator(
            '%boolean="true"/"True"/"TRUE"/"on"/"On"/"ON"/"yes"/"Yes"/"YES"',
        ),
        literal: true,
    },
    boolean_false: {
        doc: `The false literal.
.parent boolean`,
        def: parseCombinator(
            '%boolean="false"/"False"/"FALSE"/"off"/"Off"/"OFF"/"no"/"No"/"NO"',
        ),
        literal: true,
    },
    collection: {
        doc: `A collection literal.
see [[rich_collection]]
.parent atom`,
        def: parseCombinator(
            "blank@(" +
                ' ~punctuation="["' +
                " !2" +
                " &guard=()->(empty_collection | ;ws_comma.collection_item+t)" +
                ' ~punctuation="]"' +
                " )",
        ),
        run: makeFormFunc(collectionValue),
        destructure: makeDestructureFunc(collectionDestructure),
        capture: makeCaptureFunc(collectionCapture),
    },
    ws_comma: {
        doc: `[[comma]] with surrounding whitespace.
.parent collection`,
        def: parseCombinator("(blank comma blank)"),
    },
    empty_collection: {
        doc: `Empty collection literal.
.parent collection`,
        def: parseCombinator("empty_list | empty_map"),
    },
    empty_list: {
        doc: `Inside of an empty list literal.
(nothing)
.parent empty_collection`,
        def: parseCombinator("()"),
    },
    empty_map: {
        doc: `Inside of an empty map literal.
.parent empty_collection`,
        def: parseCombinator('~operator=":"'),
    },
    collection_item: {
        doc: `One item of a collection literal.
.parent collection`,
        def: parseCombinator(
            "collection_shorthand || kw_arg || splat_arg || expr",
        ),
    },
    collection_shorthand: {
        doc: `Shorthanded map entry.
The quoted target's last member name is the key, and the target is the value: ''[\`name:]'' is ''[name: name]'', ''[\`foo.bar:]'' is ''[bar: foo.bar]'', and ''[\`@x:]'' is ''[x: @x]''.
In a destructuring pattern the same form binds the other way: ''let [\`@x:] = mapping'' assigns ''mapping.x'' to ''@x''.
This is the namesake of Backolon.
.parent collection`,
        // Make sure this isn't a normal kw entry (where something is after the colon).
        def: parseCombinator(
            "blank@(" +
                " ;quote" +
                " (indexing | par_exp)" +
                ' ~operator=":"' +
                ' ;(?=blank? (comma | ~punctuation="]"))' +
                " )",
        ),
    },
    quasiquote: {
        doc: `Quasiquote template.
Returns a template Block holding the forms, with ''$'' [[unquote]]s evaluated and spliced in during construction of the block.
.parent atom`,
        def: parseCombinator(
            '#quoted=(blank@(~punctuation="{" !2 &guard=()->exprs ' +
                '~punctuation="}"))',
        ),
        run: makeFormFunc(quasiquoteImpl),
    },
    par_exp: {
        doc: `A parenthesized expression.
Can contain multiple statements. Its value is the last expression's value, similar to [[do]].
.parent atom`,
        def: parseCombinator(
            'blank@(~punctuation="(" !2 &guard=()->exprs ~punctuation=")")',
        ),
        run: makeFormFunc(function* (ctx, node) {
            return new TailCall(node.children![0]!, ctx.scope, ctx);
        }),
    },
    name: {
        doc: `An identifier.
Uses Unicode rules: XID_Start character or underscore, followed by XID_Continue characters or underscores.
.parent atom`,
        def: parseCombinator("#name=/[_\\p{XID_Start}][_\\p{XID_Continue}]*/u"),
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
// objectEntries(backolonGrammar).forEach(([rule, g]) => {
//     console.log(`${rule}: ${describeCombinator(g.def)}`);
// });

import { CSTNode, alt, describeCombinator, parseToCST, regex, rep, rule } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { describe, expect, test } from "bun:test";
import { backolonGrammar, objectEntries } from "../src";

type ASTNode = string | number | undefined | ASTNode[];
const toAST = (cst: CSTNode<any>): ASTNode => {
    const recur = (cst: CSTNode<any>): ASTNode => {
        if (cst.errorExpected) return [cst.type, describeCombinator(cst.errorExpected), cst.span.end, cst.text];
        if (cst.type) return [cst.type, ...cst.children!.map(recur)];
        return cst.text ?? undefined;
    };
    return recur(condenseCST(cst));
};

const parse = (text: string): CSTNode<any> => {
    const cst = parseToCST(text, new URL("test:"), 0, "exprs", backolonGrammar, "exprs");
    // console.log(text + "\n" + JSON.stringify(toAST(cst)));
    return cst;
};

/** Concatenating the leaves must exactly reproduce the source span */
const leaves = (node: CSTNode<any>): string[] => {
    if (node.children === undefined || node.children.length === 0) return [node.text ?? ""];
    return node.children.flatMap(leaves);
};
const checkSource = (node: CSTNode<any>, source: string): void => {
    expect(leaves(node).join("")).toBe(source.slice(node.span.begin, node.span.end));
};

const parsesFully = (text: string): CSTNode<any> => {
    const cst = parse(text);
    expect(cst.span.end).toBe(text.length);
    checkSource(cst, text);
    return cst;
};

/** Every error node (type "BAD", i.e. has errorExpected) under node, in document order */
const errorNodes = (node: CSTNode<any>): CSTNode<any>[] => [...(node.errorExpected !== undefined ? [node] : []), ...(node.children ?? []).flatMap(errorNodes)];

const TESTS: Record<string, [string, ASTNode | "BAD"][]> = {
    comments: ["## line comment", "##line comment2", "##[[ block comment ##]]", "##[[block comment2##]]", "##[[nested ##[[block comment##]]##]]"].map((x) => [x, ["exprs"]]),

    numbers: (
        [
            ["123", "int", "dec", "123"],
            ["3.14", "float", "exp", "3.14"],
            [".5", "float", "exp", ".5"],
            ["0x1F", "int", "hex", "1F"],
            ["0xc0ffee", "int", "hex", "c0ffee"],
            // cSpell: ignore ffee
            ["1.e+4", "float", "exp", "1.e+4"],
        ] as const
    ).map(([s, c, t, r]) => [s, ["exprs", [c, [t, r]]]]),

    names: ["foo", "_", "foo123", "_bar", "fn", "𓆏"].map((s) => [s, ["exprs", ["name", s]]]),

    strings: [
        [`"hello"`, ["exprs", ["i_string", ["i_body", "hello"]]]],
        [`'hello'`, ["exprs", ["r_string", ["r_body", "hello"]]]],
        [`"fizzbuzz: \\(n) mississippi"`, ["exprs", ["i_string", ["i_body", "fizzbuzz: "], ["i_interpolation", ["exprs", ["name", "n"]]], ["i_body", " mississippi"]]]],
        [`"fizzbuzz: \\(\n    print 1\n    1 + 2\n) mississippi"`, ["exprs", ["i_string", ["i_body", "fizzbuzz: "], ["i_interpolation", ["exprs", ["call", ["name", "print"], ["args", ["int", ["dec", "1"]]]], ["add", ["int", ["dec", "1"]], ["int", ["dec", "2"]]]]], ["i_body", " mississippi"]]]],
        [`"a\\"b"`, ["exprs", ["i_string", ["i_body", "a"], ["i_known_escape", '"'], ["i_body", "b"]]]],
        [`'it\\'s'`, ["exprs", ["r_string", ["r_body", "it"], ["r_escape", "\\'"], ["r_body", "s"]]]],
    ],

    "comments + separators": [
        [`## hello\nprint 1`, ["exprs", ["call", ["name", "print"], ["args", ["int", ["dec", "1"]]]]]],
        [`print 1; print 2`, ["exprs", ["call", ["name", "print"], ["args", ["int", ["dec", "1"]]]], ["call", ["name", "print"], ["args", ["int", ["dec", "2"]]]]]],
        [`print 1\nprint 2`, ["exprs", ["call", ["name", "print"], ["args", ["int", ["dec", "1"]]]], ["call", ["name", "print"], ["args", ["int", ["dec", "2"]]]]]],
        [`print 1;;;;;;;;;print 2`, ["exprs", ["call", ["name", "print"], ["args", ["int", ["dec", "1"]]]], ["call", ["name", "print"], ["args", ["int", ["dec", "2"]]]]]],
        [`;print 1;`, ["exprs", ["call", ["name", "print"], ["args", ["int", ["dec", "1"]]]]]],
        [`print 1 ## trailing\nprint 2`, ["exprs", ["call", ["name", "print"], ["args", ["int", ["dec", "1"]]]], ["call", ["name", "print"], ["args", ["int", ["dec", "2"]]]]]],
        [`##[[\nprint 1\n##]]`, ["exprs"]],
        [`###[[\nprint 1\n##]]`, ["exprs", ["call", ["name", "print"], ["args", ["int", ["dec", "1"]]]]]],
        [`##[[\nprint 1\n##]]\nprint 1\n##[[\nprint 1\n##]]`, ["exprs", ["call", ["name", "print"], ["args", ["int", ["dec", "1"]]]]]],
    ],

    "precedence/associativity": [
        // 1 + 2 * 3 : the sum's right operand is a term (2 * 3)
        [`1 + 2 * 3`, ["exprs", ["add", ["int", ["dec", "1"]], ["mul", ["int", ["dec", "2"]], ["int", ["dec", "3"]]]]]],
        // (1 + 2) * 3 : the term's left operand is a par_exp
        [`(1 + 2) * 3`, ["exprs", ["mul", ["par_exp", ["exprs", ["add", ["int", ["dec", "1"]], ["int", ["dec", "2"]]]]], ["int", ["dec", "3"]]]]],
        // left assoc: 1 + 2 + 3 nests the sum on the left
        [`1 + 2 + 3`, ["exprs", ["add", ["add", ["int", ["dec", "1"]], ["int", ["dec", "2"]]], ["int", ["dec", "3"]]]]],
        // right assoc pow: 2 ** 3 ** 2 nests factor on the right
        [`2 ** 3 ** 2`, ["exprs", ["pow", ["int", ["dec", "2"]], ["pow", ["int", ["dec", "3"]], ["int", ["dec", "2"]]]]]],
        // -2 ** 2 is -(2 ** 2): prefix outside the factor
        [`-2 ** 2`, ["exprs", ["negate", ["pow", ["int", ["dec", "2"]], ["int", ["dec", "2"]]]]]],
        // a * -b : term takes a prefix operand
        [`a * -b`, ["exprs", ["mul", ["name", "a"], ["negate", ["name", "b"]]]]],
        // -0.8-8 : (-0.8) - 8
        [`-0.8-8`, ["exprs", ["sub", ["negate", ["float", ["exp", "0.8"]]], ["int", ["dec", "8"]]]]],
        // Right associative: a = (b <- 1)
        [`a = b <- 1`, ["exprs", ["normal_assign", ["name", "a"], ["old_assign", ["name", "b"], ["int", ["dec", "1"]]]]]],
        [`x -> y -> z`, ["exprs", ["arrow", ["arrow", ["name", "x"], ["name", "y"]], ["name", "z"]]]],
        // Augmented assignment
        [`a += b /= c`, ["exprs", ["add_assign", ["name", "a"], ["div_assign", ["name", "b"], ["name", "c"]]]]],
        // Implicit calling
        // [`a + b 1 + c`, ["exprs", ["add", ["name", "a"], ["call", ["name", "b"], ["args", ["add", ["int", ["dec", "1"]], ["name", "c"]]]]]]],],calls: [[`print(1, 2)`,["exprs",["call",["name", "print"],["args",["int", ["dec", "1"]],["int", ["dec", "2"]],],],],],[`print (1, 2)`,["exprs",["call",["name", "print"],["args",["int", ["dec", "1"]],["int", ["dec", "2"]],],],],],[`print 1, 2`,["exprs",["call",["name", "print"],["args",["int", ["dec", "1"]],["int", ["dec", "2"]],],],],],// juxtaposition is right-nested: 'print print 1, 2' parses as 'print(print(1, 2))'
        [`print print 1, 2`, ["exprs", ["call", ["name", "print"], ["args", ["call", ["name", "print"], ["args", ["int", ["dec", "1"]], ["int", ["dec", "2"]]]]]]]],
        // a cascade in an implicit argument binds to the argument (as in
        // f(a..b)), not to the whole call; a pipe stays outside it
        [`f a..b`, ["exprs", ["call", ["name", "f"], ["args", ["cascade", ["name", "a"], ["up_dot"], ["name", "b"]]]]]],
        // zero args
        [`print()`, ["exprs", ["call", ["name", "print"], ["args"]]]],
        // (1,,2) has an empty middle arg (null)
        [`print(1,,2)`, ["exprs", ["call", ["name", "print"], ["args", ["int", ["dec", "1"]], ["empty_arg", undefined], ["int", ["dec", "2"]]]]]],
        [`print 1,,2`, ["exprs", ["call", ["name", "print"], ["args", ["int", ["dec", "1"]], ["empty_arg", undefined], ["int", ["dec", "2"]]]]]],
        // chained calls: f(x)(y)
        [`print(1)(2)`, ["exprs", ["call", ["call", ["name", "print"], ["args", ["int", ["dec", "1"]]]], ["args", ["int", ["dec", "2"]]]]]],
        // bare name is NOT a call
        [`print`, ["exprs", ["name", "print"]]],
        // arguments are list items too: kw pairs and splats may
        // appear directly in a call, explicit or implicit
        [`f(a: 1, b: 2)`, ["exprs", ["call", ["name", "f"], ["args", ["kw", ["name", "a"], ["int", ["dec", "1"]]], ["kw", ["name", "b"], ["int", ["dec", "2"]]]]]]],
        [`f a: 1`, ["exprs", ["call", ["name", "f"], ["args", ["kw", ["name", "a"], ["int", ["dec", "1"]]]]]]],
        [`f(...args)`, ["exprs", ["call", ["name", "f"], ["args", ["splat", ["name", "args"]]]]]],
        [`f ...args`, ["exprs", ["call", ["name", "f"], ["args", ["splat", ["name", "args"]]]]]],
        // a lone kw pair is not in an item position, and the sym
        // prefix needs adjacency (no space after the colon), so this
        // does not parse; with the space before the colon instead it
        // is an implicit call with a sym argument
        [`a: 1`, "BAD"],
        [`a :1`, ["exprs", ["call", ["name", "a"], ["args", ["sym", ["int", ["dec", "1"]]]]]]],
        // i'm not sure what this actually is supposed to do
        ["print(1, 2), 3", "BAD"],
    ],

    "unary operators": [
        [`-x`, ["exprs", ["negate", ["name", "x"]]]],
        [`!ok`, ["exprs", ["not", ["name", "ok"]]]],
        [`#x`, ["exprs", ["length", ["name", "x"]]]],
        [`#"str"`, ["exprs", ["length", ["i_string", ["i_body", "str"]]]]],
        // a splat is only valid as a list item, not a standalone unary
        [`...args`, "BAD"],
        [`x = ...y`, "BAD"],
        //  != is a comparison, not ! followed by =
        [`a != b`, ["exprs", ["comparison", ["name", "a"], ["not_equal"], ["name", "b"]]]],
        // the key-like prefixes take a member operand: :a.b is (sym a).b - technically makes no sense, but it parses
        [`:a.b`, ["exprs", ["indexing", ["sym", ["name", "a"]], ["dot"], ["name", "b"]]]],
        [`:'b'`, "BAD"],
        // member prefixes require adjacency: no space after :, ::, .
        [`: a`, "BAD"],
        [`:: a`, "BAD"],
        [`. a`, "BAD"],
    ],

    indexing: [
        // a.b.c is one flat chain: [indexing, a, dot, b, dot, c]
        [`a.b.c`, ["exprs", ["indexing", ["name", "a"], ["dot"], ["name", "b"], ["dot"], ["name", "c"]]]],
        // test it works with assignment
        [`a.b.c = d.e.f`, ["exprs", ["normal_assign", ["indexing", ["name", "a"], ["dot"], ["name", "b"], ["dot"], ["name", "c"]], ["indexing", ["name", "d"], ["dot"], ["name", "e"], ["dot"], ["name", "f"]]]]],
        [`a?.b.c = d.e?.f`, ["exprs", ["normal_assign", ["indexing", ["name", "a"], ["null_dot"], ["name", "b"], ["dot"], ["name", "c"]], ["indexing", ["name", "d"], ["dot"], ["name", "e"], ["null_dot"], ["name", "f"]]]]],
        // after a dot, only a member: a name, a number, or a par_exp
        [`a.5`, ["exprs", ["indexing", ["name", "a"], ["dot"], ["int", ["dec", "5"]]]]],
        [`a.(k)`, ["exprs", ["indexing", ["name", "a"], ["dot"], ["par_exp", ["exprs", ["name", "k"]]]]]],
        // indexing binds TIGHTER than referencing!
        [`&x.y`, ["exprs", ["ref", ["indexing", ["name", "x"], ["dot"], ["name", "y"]]]]],
        [`(*x).y`, ["exprs", ["indexing", ["par_exp", ["exprs", ["deref", ["name", "x"]]]], ["dot"], ["name", "y"]]]],
        // a string or a collection is not a member
        [`a.'b'`, "BAD"],
        [`a.[1]`, "BAD"],
        // a dangling dot: an error node for ".", a silent stop for "?."
        [`a.`, "BAD"],
        [`a?.`, "BAD"],
    ],

    cascade: [
        // one flat chain: [cascade, a, up_dot, b, up_dot, c]
        [`a..b..c`, ["exprs", ["cascade", ["name", "a"], ["up_dot"], ["name", "b"], ["up_dot"], ["name", "c"]]]],
        // the receiver is everything before the first .., calls included
        [`a.b()..c()`, ["exprs", ["cascade", ["call", ["indexing", ["name", "a"], ["dot"], ["name", "b"]], ["args"]], ["up_dot"], ["call", ["name", "c"], ["args"]]]]],
        // a section head may be computed: dynamic dispatch on a ternary-chosen name
        [`x..(foo ? 'a' : 'b')(45)`, ["exprs", ["cascade", ["name", "x"], ["up_dot"], ["call", ["par_exp", ["exprs", ["ternary", ["name", "foo"], ["r_string", ["r_body", "a"]], ["r_string", ["r_body", "b"]]]]], ["args", ["int", ["dec", "45"]]]]]]],
        // cascades are values: assignment rhs, not assignment targets
        [`x = a..b`, ["exprs", ["normal_assign", ["name", "x"], ["cascade", ["name", "a"], ["up_dot"], ["name", "b"]]]]],
        // a cascade's value is always its left side, so the receiver being guarded never changes after the first link, which makes ?.. after the first link pointless, but we still support it anyway because that makes things easier to parse
        [`a?..b..c`, ["exprs", ["cascade", ["name", "a"], ["up_dot_null"], ["name", "b"], ["up_dot"], ["name", "c"]]]],
        [`a..b?..c`, ["exprs", ["cascade", ["name", "a"], ["up_dot"], ["name", "b"], ["up_dot_null"], ["name", "c"]]]],
        // a section may be a numeric index, like a member after a dot
        [`a..5`, ["exprs", ["cascade", ["name", "a"], ["up_dot"], ["int", ["dec", "5"]]]]],
        // an assignment section's value may not itself be a cascade:
        // the ..d is a second section, not part of the assigned value
        [`a..b = c..d`, ["exprs", ["cascade", ["name", "a"], ["up_dot"], ["normal_assign", ["name", "b"], ["name", "c"]], ["up_dot"], ["name", "d"]]]],
        // a multi-line cascade on an implicit call result, with an
        // assignment section per line
        [`return makeFoo()\n  ..bar = 1\n  ..baz = 2`, ["exprs", ["call", ["name", "return"], ["args", ["cascade", ["call", ["name", "makeFoo"], ["args"]], ["up_dot"], ["normal_assign", ["name", "bar"], ["int", ["dec", "1"]]], ["up_dot"], ["normal_assign", ["name", "baz"], ["int", ["dec", "2"]]]]]]]],
        // parenthesis always reset ambients
        [`return foo()..(x()..y = 2) = 1`, ["exprs", ["call", ["name", "return"], ["args", ["cascade", ["call", ["name", "foo"], ["args"]], ["up_dot"], ["normal_assign", ["par_exp", ["exprs", ["cascade", ["call", ["name", "x"], ["args"]], ["up_dot"], ["normal_assign", ["name", "y"], ["int", ["dec", "2"]]]]]], ["int", ["dec", "1"]]]]]]]],
        // a cascade operator with no section after it: the parse
        // stops at the receiver and drops the operator
        [`a..`, "BAD"],
        [`a?..`, "BAD"],
        [`a..b..`, "BAD"],
    ],

    is: [
        // x is P is a flipped call, P(x): the predicate is just a
        // postfix, so nothing else can be swallowed into it
        [`x is callable`, ["exprs", ["normal_predicate", ["name", "x"], ["name", "callable"]]]],
        [`x is a.b`, ["exprs", ["normal_predicate", ["name", "x"], ["indexing", ["name", "a"], ["dot"], ["name", "b"]]]]],
        // the left side absorbs everything down to a sum
        [`n + 1 is even`, ["exprs", ["normal_predicate", ["add", ["name", "n"], ["int", ["dec", "1"]]], ["name", "even"]]]],
        // but a comparison stays outside it
        [`x is callable == true`, ["exprs", ["comparison", ["normal_predicate", ["name", "x"], ["name", "callable"]], ["equal"], ["boolean", ["boolean_true"]]]]],
        // left associative: x is f is g is g(f(x))
        [`x is f is g`, ["exprs", ["normal_predicate", ["normal_predicate", ["name", "x"], ["name", "f"]], ["name", "g"]]]],
        // return is just a name, so this is return(x)
        [`x is return`, ["exprs", ["normal_predicate", ["name", "x"], ["name", "return"]]]],
    ],

    pipes: [
        // pipes are left-associative
        [`a |> b it |> c it`, ["exprs", ["normal_pipe", ["normal_pipe", ["name", "a"], ["call", ["name", "b"], ["args", ["name", "it"]]]], ["call", ["name", "c"], ["args", ["name", "it"]]]]]],
        [`["hello", "world", "!"] |?> it != "!" |*> upper it`, ["exprs", ["map_pipe", ["filter_pipe", ["collection", ["i_string", ["i_body", "hello"]], ["i_string", ["i_body", "world"]], ["i_string", ["i_body", "!"]]], ["comparison", ["name", "it"], ["not_equal"], ["i_string", ["i_body", "!"]]]], ["call", ["name", "upper"], ["args", ["name", "it"]]]]]],
    ],

    ternary: [
        [`a ? b : c`, ["exprs", ["ternary", ["name", "a"], ["name", "b"], ["name", "c"]]]],
        // block expressions as branches: the colon is the ternary's,
        // not a sym prefix on fn
        [`a ? fn() b end : fn() c end`, ["exprs", ["ternary", ["name", "a"], ["fn", ["args"], ["body_exprs", ["name", "b"]]], ["fn", ["args"], ["body_exprs", ["name", "c"]]]]]],
        [`n % 15 == 0 ? "fizzbuzz" : n % 5 == 0 ? "buzz" : "\\(n)"`, ["exprs", ["ternary", ["comparison", ["mod", ["name", "n"], ["int", ["dec", "15"]]], ["equal"], ["int", ["dec", "0"]]], ["i_string", ["i_body", "fizzbuzz"]], ["ternary", ["comparison", ["mod", ["name", "n"], ["int", ["dec", "5"]]], ["equal"], ["int", ["dec", "0"]]], ["i_string", ["i_body", "buzz"]], ["i_string", ["i_interpolation", ["exprs", ["name", "n"]]]]]]]],
    ],

    let: [
        [`let a = b`, ["exprs", ["let", ["simple_let", ["let_bindings", ["normal_assign", ["name", "a"], ["name", "b"]]]]]]],
        [`let a = b c`, ["exprs", ["let", ["simple_let", ["let_bindings", ["normal_assign", ["name", "a"], ["call", ["name", "b"], ["args", ["name", "c"]]]]]]]]],
        [`let x = a, y = b in foo x end`, ["exprs", ["let", ["let_block", ["let_bindings", ["normal_assign", ["name", "x"], ["name", "a"]], ["normal_assign", ["name", "y"], ["name", "b"]]], ["body_exprs", ["call", ["name", "foo"], ["args", ["name", "x"]]]]]]]],
        [`let x = a, y = b in foo x end a b`, ["exprs", ["let", ["let_block", ["let_bindings", ["normal_assign", ["name", "x"], ["name", "a"]], ["normal_assign", ["name", "y"], ["name", "b"]]], ["body_exprs", ["call", ["name", "foo"], ["args", ["name", "x"]]]]]], ["call", ["name", "a"], ["args", ["name", "b"]]]]],
        [`let(loop) x = a in foo loop end`, ["exprs", ["let", ["let_loop_block", ["name", "loop"], ["let_block", ["let_bindings", ["normal_assign", ["name", "x"], ["name", "a"]]], ["body_exprs", ["call", ["name", "foo"], ["args", ["name", "loop"]]]]]]]]],
        [`let(loop) x = a in\n    foo loop\nend`, ["exprs", ["let", ["let_loop_block", ["name", "loop"], ["let_block", ["let_bindings", ["normal_assign", ["name", "x"], ["name", "a"]]], ["body_exprs", ["exprs", ["call", ["name", "foo"], ["args", ["name", "loop"]]]]]]]]]],
        [`let(loop) x = a in ## comment\n    foo loop\nend`, ["exprs", ["let", ["let_loop_block", ["name", "loop"], ["let_block", ["let_bindings", ["normal_assign", ["name", "x"], ["name", "a"]]], ["body_exprs", ["exprs", ["call", ["name", "foo"], ["args", ["name", "loop"]]]]]]]]]],
        [`let(loop) ##[[ inner comment ##]] x = a in ## comment\n    foo loop\nend`, ["exprs", ["let", ["let_loop_block", ["name", "loop"], ["let_block", ["let_bindings", ["normal_assign", ["name", "x"], ["name", "a"]]], ["body_exprs", ["exprs", ["call", ["name", "foo"], ["args", ["name", "loop"]]]]]]]]]],
        [`(let x = a in\n    foo loop)`, ["exprs", ["par_exp", ["exprs", ["let", ["let_block", ["let_bindings", ["normal_assign", ["name", "x"], ["name", "a"]]], ["body_exprs", ["exprs", ["call", ["name", "foo"], ["args", ["name", "loop"]]]]]]]]]]],
        [`let x = a, y = b in x y\nfoo a`, ["exprs", ["let", ["let_block", ["let_bindings", ["normal_assign", ["name", "x"], ["name", "a"]], ["normal_assign", ["name", "y"], ["name", "b"]]], ["body_exprs", ["call", ["name", "x"], ["args", ["name", "y"]]]]]], ["call", ["name", "foo"], ["args", ["name", "a"]]]]],
        // destructuring: a binding target may be any expression
        // that cannot start with a name
        [`let [x, y] = z`, ["exprs", ["let", ["simple_let", ["let_bindings", ["normal_assign", ["collection", ["name", "x"], ["name", "y"]], ["name", "z"]]]]]]],
        [`let %[x, y] = z`, ["exprs", ["let", ["simple_let", ["let_bindings", ["normal_assign", ["rich_collection", ["collection", ["name", "x"], ["name", "y"]]], ["name", "z"]]]]]]],
        [`let [a: x, b: y] = m`, ["exprs", ["let", ["simple_let", ["let_bindings", ["normal_assign", ["collection", ["kw", ["name", "a"], ["name", "x"]], ["kw", ["name", "b"], ["name", "y"]]], ["name", "m"]]]]]]],
        [`let (y) = x`, ["exprs", ["let", ["simple_let", ["let_bindings", ["normal_assign", ["par_exp", ["exprs", ["name", "y"]]], ["name", "x"]]]]]]],
        [`let x = z, (y) = x in y end`, ["exprs", ["let", ["let_block", ["let_bindings", ["normal_assign", ["name", "x"], ["name", "z"]], ["normal_assign", ["par_exp", ["exprs", ["name", "y"]]], ["name", "x"]]], ["body_exprs", ["name", "y"]]]]]],
        // only = can bind: += leaves an error node, -> stops the parse
        [`let x += 3 in x end`, "BAD"],
        [`let x -> 3 in x end`, "BAD"],
        // a doubled comma is an error, not an empty binding
        [`let x = 1,, y = 2 in y end`, "BAD"],
        // a trailing comma is silently dropped: the parse stops
        // before it instead of consuming the input
        [`let x = 1,`, "BAD"],
    ],

    if: [
        [`if a == b then c() end`, ["exprs", ["if", ["comparison", ["name", "a"], ["equal"], ["name", "b"]], ["if_no_else", ["body_exprs", ["call", ["name", "c"], ["args"]]]]]]],
        [`if a == b then\n    c()\nend`, ["exprs", ["if", ["comparison", ["name", "a"], ["equal"], ["name", "b"]], ["if_no_else", ["body_exprs", ["exprs", ["call", ["name", "c"], ["args"]]]]]]]],
        [`if a == b\n    c()\nend`, ["exprs", ["if", ["comparison", ["name", "a"], ["equal"], ["name", "b"]], ["if_no_else", ["body_exprs", ["exprs", ["call", ["name", "c"], ["args"]]]]]]]],
        [`if a == b then c() else d() end`, ["exprs", ["if", ["comparison", ["name", "a"], ["equal"], ["name", "b"]], ["if_else", ["body_exprs", ["call", ["name", "c"], ["args"]]], ["body_exprs", ["call", ["name", "d"], ["args"]]]]]]],
        [`if a == b then\n    c()\nelse\n    d()\nend`, ["exprs", ["if", ["comparison", ["name", "a"], ["equal"], ["name", "b"]], ["if_else", ["body_exprs", ["exprs", ["call", ["name", "c"], ["args"]]]], ["body_exprs", ["exprs", ["call", ["name", "d"], ["args"]]]]]]]],
        [`if a == b\n    c()\nelse\n    d()\nend`, ["exprs", ["if", ["comparison", ["name", "a"], ["equal"], ["name", "b"]], ["if_else", ["body_exprs", ["exprs", ["call", ["name", "c"], ["args"]]]], ["body_exprs", ["exprs", ["call", ["name", "d"], ["args"]]]]]]]],
        // one-liners (caused bugs previously)
        ["let out = []\nfor i = [1, 2, 3]\n    if i > 1 then out += [i]\nend\nout", ["exprs", ["let", ["simple_let", ["let_bindings", ["normal_assign", ["name", "out"], ["collection", ["empty_list"]]]]]], ["for", ["normal_assign", ["name", "i"], ["collection", ["int", ["dec", "1"]], ["int", ["dec", "2"]], ["int", ["dec", "3"]]]], ["body_exprs", ["exprs", ["if", ["comparison", ["name", "i"], ["greater"], ["int", ["dec", "1"]]], ["if_no_else", ["body_exprs", ["add_assign", ["name", "out"], ["collection", ["name", "i"]]]]]]]]], ["name", "out"]]],
        ["let g = gen fn() if true then yield 1\nend\n[...g()]", ["exprs", ["let", ["simple_let", ["let_bindings", ["normal_assign", ["name", "g"], ["call", ["name", "gen"], ["args", ["fn", ["args"], ["body_exprs", ["if", ["boolean", ["boolean_true"]], ["if_no_else", ["body_exprs", ["call", ["name", "yield"], ["args", ["int", ["dec", "1"]]]]]]]]]]]]]]], ["collection", ["splat", ["call", ["name", "g"], ["args"]]]]]],
        ["let f = fn(x) if x then 1\nend\nf(true)", ["exprs", ["let", ["simple_let", ["let_bindings", ["normal_assign", ["name", "f"], ["fn", ["args", ["name", "x"]], ["body_exprs", ["if", ["name", "x"], ["if_no_else", ["body_exprs", ["int", ["dec", "1"]]]]]]]]]]], ["call", ["name", "f"], ["args", ["boolean", ["boolean_true"]]]]]],
        ["if true then 1 else 2 end", ["exprs", ["if", ["boolean", ["boolean_true"]], ["if_else", ["body_exprs", ["int", ["dec", "1"]]], ["body_exprs", ["int", ["dec", "2"]]]]]]],
        ["if false then\n    1\nelse\n    2\nend", ["exprs", ["if", ["boolean", ["boolean_false"]], ["if_else", ["body_exprs", ["exprs", ["int", ["dec", "1"]]]], ["body_exprs", ["exprs", ["int", ["dec", "2"]]]]]]]],
        ["if true then begin 1 end else 2 end", ["exprs", ["if", ["boolean", ["boolean_true"]], ["if_else", ["body_exprs", ["do", ["body_exprs", ["exprs", ["int", ["dec", "1"]]]]]], ["body_exprs", ["int", ["dec", "2"]]]]]]],
    ],

    while: [
        [`while a == b do c() end`, ["exprs", ["while", ["comparison", ["name", "a"], ["equal"], ["name", "b"]], ["body_exprs", ["do", ["body_exprs", ["exprs", ["call", ["name", "c"], ["args"]]]]]]]]],
        [`while a == b\n    c()\nend`, ["exprs", ["while", ["comparison", ["name", "a"], ["equal"], ["name", "b"]], ["body_exprs", ["exprs", ["call", ["name", "c"], ["args"]]]]]]],
    ],

    trycatch: [
        [`try x() catch e = ENOENT do b(e) end catch e = EPERM do c(e) end`, ["exprs", ["trycatch", ["body_exprs", ["exprs", ["call", ["name", "x"], ["args"]]]], ["trycatch_handler", ["normal_assign", ["name", "e"], ["name", "ENOENT"]], ["body_exprs", ["do", ["body_exprs", ["exprs", ["call", ["name", "b"], ["args", ["name", "e"]]]]]]]], ["trycatch_handler", ["normal_assign", ["name", "e"], ["name", "EPERM"]], ["body_exprs", ["do", ["body_exprs", ["exprs", ["call", ["name", "c"], ["args", ["name", "e"]]]]]]]], undefined, undefined]]],
        [`try x() catch e = ENOENT do b(e) end catch e = EPERM do c(e) end else foo() finally bar() end`, ["exprs", ["trycatch", ["body_exprs", ["exprs", ["call", ["name", "x"], ["args"]]]], ["trycatch_handler", ["normal_assign", ["name", "e"], ["name", "ENOENT"]], ["body_exprs", ["do", ["body_exprs", ["exprs", ["call", ["name", "b"], ["args", ["name", "e"]]]]]]]], ["trycatch_handler", ["normal_assign", ["name", "e"], ["name", "EPERM"]], ["body_exprs", ["do", ["body_exprs", ["exprs", ["call", ["name", "c"], ["args", ["name", "e"]]]]]]]], ["trycatch_else", ["body_exprs", ["call", ["name", "foo"], ["args"]]]], ["trycatch_finally", ["body_exprs", ["call", ["name", "bar"], ["args"]]]]]]],
        [`try\n    x()\ncatch e = ENOENT\n    b(e)\nelse\n    foo()\nfinally\n    bar()\nend`, ["exprs", ["trycatch", ["body_exprs", ["exprs", ["call", ["name", "x"], ["args"]]]], ["trycatch_handler", ["normal_assign", ["name", "e"], ["name", "ENOENT"]], ["body_exprs", ["exprs", ["call", ["name", "b"], ["args", ["name", "e"]]]]]], ["trycatch_else", ["body_exprs", ["exprs", ["call", ["name", "foo"], ["args"]]]]], ["trycatch_finally", ["body_exprs", ["exprs", ["call", ["name", "bar"], ["args"]]]]]]]],
    ],

    for: [
        [`for i = range 1, 100 do print fizzbuzz i end`, ["exprs", ["for", ["normal_assign", ["name", "i"], ["call", ["name", "range"], ["args", ["int", ["dec", "1"]], ["int", ["dec", "100"]]]]], ["body_exprs", ["do", ["body_exprs", ["exprs", ["call", ["name", "print"], ["args", ["call", ["name", "fizzbuzz"], ["args", ["name", "i"]]]]]]]]]]]],
        [`for i = range 1, 100\n    print fizzbuzz i\nend`, ["exprs", ["for", ["normal_assign", ["name", "i"], ["call", ["name", "range"], ["args", ["int", ["dec", "1"]], ["int", ["dec", "100"]]]]], ["body_exprs", ["exprs", ["call", ["name", "print"], ["args", ["call", ["name", "fizzbuzz"], ["args", ["name", "i"]]]]]]]]]],
    ],

    fn: [
        [`fn(x) x + 1`, ["exprs", ["fn", ["args", ["name", "x"]], ["body_exprs", ["add", ["name", "x"], ["int", ["dec", "1"]]]]]]],
        [`fn (x) x + 1`, ["exprs", ["fn", ["args", ["name", "x"]], ["body_exprs", ["add", ["name", "x"], ["int", ["dec", "1"]]]]]]],
        [`fn(x)\n    x + 1\nend`, ["exprs", ["fn", ["args", ["name", "x"]], ["body_exprs", ["exprs", ["add", ["name", "x"], ["int", ["dec", "1"]]]]]]]],
        [`fn(x, y, ...z) x`, ["exprs", ["fn", ["args", ["name", "x"], ["name", "y"], ["splat", ["name", "z"]]], ["body_exprs", ["name", "x"]]]]],
        [`fn(x) callcc fn(c) c`, ["exprs", ["fn", ["args", ["name", "x"]], ["body_exprs", ["call", ["name", "callcc"], ["args", ["fn", ["args", ["name", "c"]], ["body_exprs", ["name", "c"]]]]]]]]],
        [`fn(x) x;\nfn(x) x`, ["exprs", ["fn", ["args", ["name", "x"]], ["body_exprs", ["name", "x"]]], ["fn", ["args", ["name", "x"]], ["body_exprs", ["name", "x"]]]]],
        [`fn(x) x\nfn(x) x`, ["exprs", ["fn", ["args", ["name", "x"]], ["body_exprs", ["name", "x"]]], ["fn", ["args", ["name", "x"]], ["body_exprs", ["name", "x"]]]]],
    ],

    "lists/maps": [
        [`[1, x, 3]`, ["exprs", ["collection", ["int", ["dec", "1"]], ["name", "x"], ["int", ["dec", "3"]]]]],
        [`[]`, ["exprs", ["collection", ["empty_list"]]]],
        [`[:]`, ["exprs", ["collection", ["empty_map"]]]],
        [`[foo: 1, bar: 2]`, ["exprs", ["collection", ["kw", ["name", "foo"], ["int", ["dec", "1"]]], ["kw", ["name", "bar"], ["int", ["dec", "2"]]]]]],
        // a kw key must be a member: a number is one, and a computed
        // key goes through a par_exp
        [`[5: 1]`, ["exprs", ["collection", ["kw", ["int", ["dec", "5"]], ["int", ["dec", "1"]]]]]],
        [`[(a.b): 1]`, ["exprs", ["collection", ["kw", ["par_exp", ["exprs", ["indexing", ["name", "a"], ["dot"], ["name", "b"]]]], ["int", ["dec", "1"]]]]]],
        // a prefixed member is a key too: a sym key is a pair, not a
        // call of the sym on a sym of the value
        [`[:x: 1]`, ["exprs", ["collection", ["kw", ["sym", ["name", "x"]], ["int", ["dec", "1"]]]]]],
        [`[:x: 1, :y: 2]`, ["exprs", ["collection", ["kw", ["sym", ["name", "x"]], ["int", ["dec", "1"]]], ["kw", ["sym", ["name", "y"]], ["int", ["dec", "2"]]]]]],
        [`[::x: 1]`, ["exprs", ["collection", ["kw", ["unique_sym", ["name", "x"]], ["int", ["dec", "1"]]]]]],
        [`[(:x): 1]`, ["exprs", ["collection", ["kw", ["par_exp", ["exprs", ["sym", ["name", "x"]]]], ["int", ["dec", "1"]]]]]],
        [`[a ? b : c]`, ["exprs", ["collection", ["ternary", ["name", "a"], ["name", "b"], ["name", "c"]]]]],
        [`[\`foo:]`, ["exprs", ["collection", ["collection_shorthand", ["name", "foo"]]]]],
        [`[\`foo:, \`bar: baz]`, ["exprs", ["collection", ["collection_shorthand", ["name", "foo"]], ["kw", ["quote", ["name", "bar"]], ["name", "baz"]]]]],
        // splats are items too: a positional one and a kw one
        [`[...args]`, ["exprs", ["collection", ["splat", ["name", "args"]]]]],
        [`[...:m]`, ["exprs", ["collection", ["splat_kw", ["name", "m"]]]]],
        // a kw value is an assign_rev: it may itself be an assignment,
        // and it stops at the item's comma
        [`[a: x = 1, b: 2]`, ["exprs", ["collection", ["kw", ["name", "a"], ["normal_assign", ["name", "x"], ["int", ["dec", "1"]]]], ["kw", ["name", "b"], ["int", ["dec", "2"]]]]]],
        // % before a collection is rich_collection: at runtime the
        // Array is reinterpreted as a Set, the Object as a Map
        [`%[a, b]`, ["exprs", ["rich_collection", ["collection", ["name", "a"], ["name", "b"]]]]],
        [`%[a: 1]`, ["exprs", ["rich_collection", ["collection", ["kw", ["name", "a"], ["int", ["dec", "1"]]]]]]],
        [`%[]`, ["exprs", ["rich_collection", ["collection", ["empty_list"]]]]],
        [`%[:]`, ["exprs", ["rich_collection", ["collection", ["empty_map"]]]]],
        [`1 + % 2`, ["exprs", ["add", ["int", ["dec", "1"]], ["rich_collection", ["int", ["dec", "2"]]]]]],
    ],

    quotes: [
        ["`(x + y)", ["exprs", ["quote", ["par_exp", ["exprs", ["add", ["name", "x"], ["name", "y"]]]]]]],
        ["`name", ["exprs", ["quote", ["name", "name"]]]],
        ["``(x)", ["exprs", ["quote", ["quote", ["par_exp", ["exprs", ["name", "x"]]]]]]],
        ["{$x}", ["exprs", ["quasiquote", ["exprs", ["unquote", ["name", "x"]]]]]],
    ],

    parens: [
        [`(1 + 2) * 3`, ["exprs", ["mul", ["par_exp", ["exprs", ["add", ["int", ["dec", "1"]], ["int", ["dec", "2"]]]]], ["int", ["dec", "3"]]]]],
        [`(print 1; print 2)`, ["exprs", ["par_exp", ["exprs", ["call", ["name", "print"], ["args", ["int", ["dec", "1"]]]], ["call", ["name", "print"], ["args", ["int", ["dec", "2"]]]]]]]],
        [`(a)`, ["exprs", ["par_exp", ["exprs", ["name", "a"]]]]],
        [`()`, ["exprs", ["par_exp", ["exprs"]]]],
        [`(f)(x)`, ["exprs", ["call", ["par_exp", ["exprs", ["name", "f"]]], ["args", ["name", "x"]]]]],
    ],

    "README examples": [
        [`print "Hello, World!"`, ["exprs", ["call", ["name", "print"], ["args", ["i_string", ["i_body", "Hello, World!"]]]]]],
        [`["hello", "world", "!"] |?> it != "!" |*> upper it`, ["exprs", ["map_pipe", ["filter_pipe", ["collection", ["i_string", ["i_body", "hello"]], ["i_string", ["i_body", "world"]], ["i_string", ["i_body", "!"]]], ["comparison", ["name", "it"], ["not_equal"], ["i_string", ["i_body", "!"]]]], ["call", ["name", "upper"], ["args", ["name", "it"]]]]]],
        // TODO: rest of these
    ],

    // Inside brackets nothing can end an enclosing block, so the guard is
    // reset and soft keywords are usable as ordinary names. These first
    // cases were errors (or truncated parses) with the old global guard.
    "contextual soft keywords": [
        ["(else)", ["exprs", ["par_exp", ["exprs", ["name", "else"]]]]],
        ["(in)", ["exprs", ["par_exp", ["exprs", ["name", "in"]]]]],
        ["(is)", ["exprs", ["par_exp", ["exprs", ["name", "is"]]]]],
        ["(end)", ["exprs", ["par_exp", ["exprs", ["name", "end"]]]]],
        ["(let else = a in else end)", ["exprs", ["par_exp", ["exprs", ["let", ["let_block", ["let_bindings", ["normal_assign", ["name", "else"], ["name", "a"]]], ["body_exprs", ["name", "else"]]]]]]]],
        ["let x = (in) in x end", ["exprs", ["let", ["let_block", ["let_bindings", ["normal_assign", ["name", "x"], ["par_exp", ["exprs", ["name", "in"]]]]], ["body_exprs", ["name", "x"]]]]]],
    ],

    "format operator": [
        [`1 %% 2`, ["exprs", ["format", ["int", ["dec", "1"]], ["int", ["dec", "2"]]]]],
        // format binds at the term level, like the other term operators
        [`1 + 2 %% 3 * 4`, ["exprs", ["add", ["int", ["dec", "1"]], ["mul", ["format", ["int", ["dec", "2"]], ["int", ["dec", "3"]]], ["int", ["dec", "4"]]]]]],
    ],
};

describe.each(objectEntries(TESTS))("%s", (_, list) => {
    test.each(list.map(([s, n]) => [JSON.stringify(s), s, n]))("%s", (_, str, node) => {
        // a "BAD" entry must not parse cleanly: it either stops
        // before the end of the input (silent truncation) or
        // leaves an error node behind (recovery), or both
        if (node === "BAD") {
            const cst = parse(str);
            checkSource(cst, str);
            expect(errorNodes(cst).length > 0 || cst.span.end < str.length).toBeTrue();
            return;
        }
        expect(toAST(parsesFully(str))).toEqual(node);
    });
});

describe("error nodes", () => {
    // bare "@" is this: it parses cleanly as a this form with no member
    test("@", () => {
        const text = "@";
        const cst = parse(text);
        expect(cst.span.end).toBe(text.length);
        checkSource(cst, text);
        expect(errorNodes(cst)).toHaveLength(0);
        expect(toAST(cst)).toEqual(["exprs", ["this"]]);
    });
    // "(+)" is invalid since + needs at least an argument after it
    test("(+)", () => {
        const text = "1 + (+) + 1";
        const cst = parse(text);
        expect(cst.span.end).toBe(text.length);
        checkSource(cst, text);
        const errors = errorNodes(cst);
        expect(errors).toHaveLength(1);
        expect(errors[0]!.text).toBe("+");
        expect([errors[0]!.span.begin, errors[0]!.span.end]).toEqual([5, 6]);
        // add(add(1, BAD), 1): nested sums, error inside the inner one, not toplevel
        const ast = toAST(cst) as ASTNode[];
        expect(ast[0]).toBe("exprs");
        const outer = ast[1] as ASTNode[];
        expect(outer[0]).toBe("add");
        expect((outer[1] as ASTNode[])[0]).toBe("add");
    });
});

describe("blank wrappers", () => {
    const nodeTypes = (node: CSTNode<any>, into = new Set<string>()): Set<string> => {
        if (node.type !== null) into.add(node.type);
        for (const child of node.children) nodeTypes(child, into);
        return into;
    };

    test("blank_required and blank_sameline produce plain blank nodes", () => {
        // the wrappers declare no ignoredness (or nodes) of their own:
        // nonempty/sameline pass blank's node through and the rule call
        // elides to it, so their positions hold blank nodes whose
        // droppability is blank's own
        const types = nodeTypes(parsesFully("let a = 1, b = 2"));
        expect(types.has("blank_required")).toBeFalse();
        expect(types.has("blank_sameline")).toBeFalse();
        expect(types.has("blank")).toBeTrue();
    });

    test("stripping blank's ignored brings comments back at condense", () => {
        // what an annotation patch does: remove the ignored(...) from
        // blank's definition, and nothing else
        const annotated = {
            ...backolonGrammar,
            blank: { def: rep(false, alt(regex(/\s*/), rule("comment"))) },
        } as typeof backolonGrammar;
        const src = "a. ## c\n b";
        const findAll = (node: CSTNode<any>, type: string, into: CSTNode<any>[] = []): CSTNode<any>[] => {
            if (node.type === type) into.push(node);
            for (const child of node.children) findAll(child, type, into);
            return into;
        };
        const withIgnored = condenseCST(parse(src));
        expect(findAll(withIgnored, "comment")).toEqual([]);
        const withoutIgnored = condenseCST(parseToCST(src, new URL("test:"), 0, "exprs", annotated, "exprs"));
        const comments = findAll(withoutIgnored, "comment");
        expect(comments.length).toBe(1);
        expect(leaves(comments[0]!).join("")).toBe("## c\n");
    });
});

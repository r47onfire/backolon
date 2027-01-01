import {
    adopt,
    alt,
    altFirst,
    ambient,
    bind,
    cut,
    describeCombinator,
    die,
    donate,
    if_,
    ignored,
    joined,
    kw,
    lit,
    lookahead,
    nonempty,
    nothing,
    op,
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
} from "@r47onfire/nebula";
import { describe, expect, test } from "bun:test";
import { makeVMWithBuiltins, testTest } from "./utils";

// The canonical table below pins the symbolic syntax strings directly;
// a separate test round-trips describeCombinator output through
// \rule{...} and expects every combinator back exactly.

let moduleCount = 0;
const runModule = async (vm: any, source: string) => {
    const task = vm.startThread(
        new URL(`test:///metagrammar-${moduleCount++}.bk`),
        source,
    );
    let error: any;
    task.on("error", (e: any) => (error = e));
    await vm.waitForAll();
    if (error) throw error;
    return task.result;
};
const runRule = async (vm: any, source: string) =>
    (
        await runModule(
            vm,
            `let g = use import "core:grammar"\nlet result = \\rule{ ${source} }`,
        )
    ).get("result");
// A whole table in one module: loading core:grammar per case is slow.
const runRules = async (vm: any, sources: string[]) =>
    (
        await runModule(
            vm,
            'let g = use import "core:grammar"\nlet results = [\n' +
                sources.map((source) => `\\rule{ ${source} },`).join("\n") +
                "\n]",
        )
    ).get("results");

const blank = rule("blank");
const expr = rule("expr");
const repeatItems = (required: boolean, ...items: any[]): any => ({
    op: "repeat",
    items,
    required,
});
const regexLiteral = (source: string, flags: string): any => ({
    op: "literal",
    pattern: [source, flags],
});

// Canonical describe syntax -> exactly the combinator it describes.
const canonical: [string, any][] = [
    // lit / regex
    ['"x"', lit("x")],
    ['""', lit("")],
    [String.raw`"a\n\"b\\cA"`, lit('a\n"b\\cA')],
    ["/a+\\/b/i", regex(/a+\/b/i)],
    ["/[/]/d", regex(/[/]/d)],
    ["/(?:)/", regex(/(?:)/)],
    ['regex("a/b", "ig")', regexLiteral("a/b", "ig")],
    ['regex("a\\nb", "")', regexLiteral("a\nb", "")],
    // keyword / opsym
    ['%keyword="shout"', kw("keyword", "shout")],
    ['%tag="a"/"b"', kw("tag", "a", "b")],
    ["%tag=", kw("tag")],
    ['%"my tag"="a"', kw("my tag", "a")],
    ['~operator="+"', op("operator", "+")],
    ['~"my tag"="<<"', op("my tag", "<<")],
    // ignored / donate / adopt
    [';("x")', ignored(lit("x"))],
    [">(expr)", donate(expr)],
    ["<(expr)", adopt(expr)],
    // rule
    ["expr", rule("expr")],
    ['<"my rule">', rule("my rule")],
    ['<name("x", expr)>', rule("name", lit("x"), expr)],
    ['<name("x",)>', rule("name", lit("x"))],
    // param / ambient
    ["$op", param("op")],
    ['$op:("x")', param("op", lit("x"))],
    ['$"my param":("x")', param("my param", lit("x"))],
    ["@ctx", ambient("ctx")],
    ['@ctx:("x")', ambient("ctx", lit("x"))],
    // bind
    ['&ctx=("x")->(expr)', bind("ctx", false, lit("x"), expr)],
    ['&+ctx=("x")->(expr)', bind("ctx", true, lit("x"), expr)],
    ['&"my ctx"=("x")->(expr)', bind("my ctx", false, lit("x"), expr)],
    // exact sequence / separator sequence
    ['("x" expr)', seq(lit("x"), expr)],
    ["(,)", seq()],
    ['("x",)', seq(lit("x"))],
    ['(",")@(expr expr)', ssep(lit(","), expr, expr)],
    ['(",")@(,)', ssep(lit(","))],
    ['(",")@(expr,)', ssep(lit(","), expr)],
    // alternatives
    ['("x" | "y")', alt(lit("x"), lit("y"))],
    ['("x" || "y")', altFirst(lit("x"), lit("y"))],
    ['("x" |)', alt(lit("x"))],
    ['("x" ||)', altFirst(lit("x"))],
    ["(|)", alt()],
    ["(||)", altFirst()],
    // optional / repeat
    ['("x")?', opt(lit("x"))],
    ['("x")*', rep(false, lit("x"))],
    ['("x")+', rep(true, lit("x"))],
    ['("x", "y")*', repeatItems(false, lit("x"), lit("y"))],
    ['("x", "y")+', repeatItems(true, lit("x"), lit("y"))],
    ["(,)*", repeatItems(false)],
    ["(,)+", repeatItems(true)],
    ['(("x" "y"))*', rep(false, seq(lit("x"), lit("y")))],
    ['(("x" "y"))?', opt(seq(lit("x"), lit("y")))],
    // joined, every flag combination
    ['(",").(expr)+', joined(lit(","), expr, false, false)],
    ['(",").(expr)+2', joined(lit(","), expr, true, false)],
    ['(",").(expr)+t', joined(lit(","), expr, false, true)],
    ['(",").(expr)+2t', joined(lit(","), expr, true, true)],
    // if / tag / cut / lookahead / nonempty / sameline / nothing / try / die
    ['(?(expr) ("x") // ("y"))', if_(expr, lit("x"), lit("y"))],
    ['#keyword=("x")', tag("keyword", lit("x"))],
    ['#"my tag"=("x")', tag("my tag", lit("x"))],
    ["!0", cut(0)],
    ["!1", cut(1)],
    ["!2", cut(2)],
    ['(?=("x"))', lookahead(true, lit("x"))],
    ['(?!("x"))', lookahead(false, lit("x"))],
    ['(+"x")', nonempty(lit("x"))],
    ['(="x")', sameline(lit("x"))],
    ["()", nothing()],
    ['[("x")]', try_(lit("x"))],
    ['^"msg"', die("msg")],
    ['^""', die("")],
    // nesting: every wrapper around a sequence/alternative child
    [
        '(%keyword="if" ;(" ") expr (("x") | ("y"))? [("z")])',
        seq(
            kw("keyword", "if"),
            ignored(lit(" ")),
            expr,
            opt(alt(lit("x"), lit("y"))),
            try_(lit("z")),
        ),
    ],
    ['("x" "y" | ("z",))', alt(seq(lit("x"), lit("y")), seq(lit("z")))],
    [
        '&ctx=(%keyword="a"/"b")->((expr !2 ^"no"))',
        bind(
            "ctx",
            false,
            kw("keyword", "a", "b"),
            seq(expr, cut(2), die("no")),
        ),
    ],
    [';(("a" | "b"))', ignored(alt(lit("a"), lit("b")))],
    ['#tag=(("a" "b"))', tag("tag", seq(lit("a"), lit("b")))],
    ['$x:(("a")?)', param("x", opt(lit("a")))],
    [
        '&x=(("a" | "b"))->(("c" "d"))',
        bind("x", false, alt(lit("a"), lit("b")), seq(lit("c"), lit("d"))),
    ],
    ['<name("a" "b",)>', rule("name", seq(lit("a"), lit("b")))],
    [
        '(("a" | "b") ("c" "d"))',
        seq(alt(lit("a"), lit("b")), seq(lit("c"), lit("d"))),
    ],
    ['("a" "b", "c")*', repeatItems(false, seq(lit("a"), lit("b")), lit("c"))],
    [
        '(("a" | "b")).(("c" "d"))+2t',
        joined(alt(lit("a"), lit("b")), seq(lit("c"), lit("d")), true, true),
    ],
    ['(("a" | "b"))@(expr,)', ssep(alt(lit("a"), lit("b")), expr)],
    [
        '(?(("a" | "b")) (("c" "d")) // (("e")?))',
        if_(alt(lit("a"), lit("b")), seq(lit("c"), lit("d")), opt(lit("e"))),
    ],
    ['(?=(("a" "b")))', lookahead(true, seq(lit("a"), lit("b")))],
    ['(+("a" "b"))', nonempty(seq(lit("a"), lit("b")))],
    ['(=("a" | "b"))', sameline(alt(lit("a"), lit("b")))],
    ['[(("a" | "b"))]', try_(alt(lit("a"), lit("b")))],
];

// Human forms: existing function syntax, juxtaposition, prefixes.
const human: [string, any][] = [
    // existing forms
    [
        'kw("shout") ":" expr',
        seq(kw("keyword", "shout"), blank, lit(":"), blank, expr),
    ],
    ['op("+")', op("operator", "+")],
    ['lit("x")', lit("x")],
    ["rule(expr)", expr],
    ['rule("expr")', expr],
    ['(expr | "nothing")?', opt(alt(expr, lit("nothing")))],
    ['kw ("shout")', kw("keyword", "shout")],
    ['kw("keyword", "shout")', kw("keyword", "shout")],
    ['kw("tag", "a", "b")', kw("tag", "a", "b")],
    ['op("operator", "+")', op("operator", "+")],
    ['rule(name, "x", expr)', rule("name", lit("x"), expr)],
    // bare primaries
    ["expr", expr],
    ['"str"', lit("str")],
    ["'raw'", lit("raw")],
    ["/re/i", regex(/re/i)],
    ['[expr | "x"]', try_(alt(expr, lit("x")))],
    ["[]", try_(nothing())],
    ["!", cut(1)],
    ["!Infinity", seq(cut(1), blank, rule("Infinity"))],
    ["^", die("")],
    ['^"msg"', die("msg")],
    // regex() call forms
    ["regex(/a+\\/b/i)", regex(/a+\/b/i)],
    ["ignored(regex('a+'))", ignored(regexLiteral("a+", ""))],
    ['seq("a", expr)', seq(lit("a"), expr)],
    ['regex("a/b", "ig")', regexLiteral("a/b", "ig")],
    ['regex("src")', regexLiteral("src", "")],
    // prefixes bind tighter than postfix
    [";expr", ignored(expr)],
    [">expr", donate(expr)],
    ["<expr", adopt(expr)],
    [";expr?", opt(ignored(expr))],
    [">expr*", rep(false, donate(expr))],
    ["#tag=expr", tag("tag", expr)],
    ["#tag=expr+", rep(true, tag("tag", expr))],
    ["$x:expr", param("x", expr)],
    ["$x:expr?", opt(param("x", expr))],
    ["@x:expr", ambient("x", expr)],
    ["@x:expr*", rep(false, ambient("x", expr))],
    ["&x=expr->body", bind("x", false, expr, rule("body"))],
    ["&+x=(expr)->(body)?", opt(bind("x", true, expr, rule("body")))],
    // juxtaposition inserts blanks, including around a grouped item
    [
        'expr blank ("," expr)*',
        seq(expr, blank, blank, blank, rep(false, seq(lit(","), expr))),
    ],
    ["blank (expr)", seq(blank, blank, expr)],
    // alternatives and postfix at the top level
    ['"x" | "y" | "z"', alt(lit("x"), lit("y"), lit("z"))],
    ['"x" || "y"', altFirst(lit("x"), lit("y"))],
    ["expr?*+", rep(true, rep(false, opt(expr)))],
    ['("x" "y") * *', rep(false, rep(false, seq(lit("x"), lit("y"))))],
    // separator / joined suffixes on human primaries
    ['","@(expr, expr)', ssep(lit(","), expr, expr)],
    ['","@(expr expr)', ssep(lit(","), expr, expr)],
    ['| "a"\n| "b"', alt(lit("a"), lit("b"))],
    ['|| "a"\n|| "b"', altFirst(lit("a"), lit("b"))],
    ['| | "b"', alt(nothing(), lit("b"))],
    [
        '("a" "b" "c", "d", "e")+',
        repeatItems(
            true,
            seq(lit("a"), lit("b"), lit("c")),
            lit("d"),
            lit("e"),
        ),
    ],
    ['","@(expr)', ssep(lit(","), expr)],
    ["blank@(expr,)", ssep(blank, expr)],
    ['",".expr+', joined(lit(","), expr, false, false)],
    ['",".expr+2t', joined(lit(","), expr, true, true)],
    ['",".expr+t?', opt(joined(lit(","), expr, false, true))],
    // adjacency disambiguation
    ['%tag= "a"', seq(kw("tag"), blank, lit("a"))],
    ['^ "msg"', seq(die(""), blank, lit("msg"))],
    [
        '",".expr+true',
        seq(joined(lit(","), expr, false, false), blank, rule("true")),
    ],
    [';("x" | "y")', ignored(alt(lit("x"), lit("y")))],
    [';kw("x")', ignored(kw("keyword", "x"))],
    [";/re/", ignored(regex(/re/))],
    [";[expr]", ignored(try_(expr))],
    ["#tag=[expr]", tag("tag", try_(expr))],
    ["$x:[expr]", param("x", try_(expr))],
    ["<[expr]", adopt(try_(expr))],
    ['>kw("x")', donate(kw("keyword", "x"))],
    ["%tag='a'/'b'", kw("tag", "a", "b")],
    ["~tag='+'", op("tag", "+")],
    [String.raw`<"a\"b">`, rule('a"b')],
    ["/}/", regex(/}/)],
    ["/a{2,3}/", regex(/a{2,3}/)],
    ["^'msg'", die("msg")],
    ["|", alt()],
    ["||", altFirst()],
    ['expr"lit"', seq(expr, blank, lit("lit"))],
    ['("x", "y")*?', opt(repeatItems(false, lit("x"), lit("y")))],
    ['("x", "y")**', rep(false, repeatItems(false, lit("x"), lit("y")))],
    ['(",")@(expr,)?', opt(ssep(lit(","), expr))],
    ['",".;expr+', joined(lit(","), ignored(expr), false, false)],
    [';","@(expr,)', ssep(ignored(lit(",")), expr)],
    [String.raw`"a\(1 + 1)b"`, lit("a2b")],
];

describe("metagrammar", () => {
    // Generous timeouts: the first core:grammar import in the process
    // parses grammar.bk, which is most of the time here.
    test("canonical describe syntax round-trips", async () => {
        const vm = makeVMWithBuiltins();
        const results = await runRules(
            vm,
            canonical.map(([source]) => source),
        );
        canonical.forEach(([, expected], i) =>
            expect(results[i]).toEqual(expected),
        );
    }, 30000);

    test("describeCombinator output round-trips", async () => {
        const vm = makeVMWithBuiltins();
        const combinators = [
            ...canonical.map(([, combinator]) => combinator),
            regexLiteral("", ""),
            regexLiteral("", "i"),
            regex(/x/d),
            kw(""),
            tag("", lit("x")),
            rule(""),
            param(""),
            ambient(""),
            bind("", true, nothing(), nothing()),
        ];
        const results = await runRules(
            vm,
            combinators.map((combinator) => describeCombinator(combinator)),
        );
        combinators.forEach((expected, i) =>
            expect(results[i]).toEqual(expected),
        );
    }, 30000);

    test("human and existing forms", async () => {
        const vm = makeVMWithBuiltins();
        const results = await runRules(
            vm,
            human.map(([source]) => source),
        );
        human.forEach(([, expected], i) =>
            expect(results[i]).toEqual(expected),
        );
    }, 30000);

    testTest(test, "mixing | and || is a bad_rule error", async (vm) => {
        for (const source of [
            '"x" | "y" || "z"',
            '("x" || "y" | "z")',
            '"x" | | "y"',
        ])
            await expect(runRule(vm, source)).rejects.toThrow(
                "backolon.grammar.bad_rule",
            );
    });

    testTest(test, "bad calls and regexes are bad_rule errors", async (vm) => {
        for (const source of [
            'foo("x")',
            'kw(expr | "x")',
            "regex(name)",
            'regex("(", "")',
            'regex("a", "x")',
            "/a**/",
            "/a/ii",
        ])
            await expect(runRule(vm, source)).rejects.toThrow(
                "backolon.grammar.bad_rule",
            );
    });

    testTest(test, "non-integer cut depths are errors", async (vm) => {
        // depth is a first-party integer rule in the metagrammar, so
        // describe output for exotic depths does not parse back; it
        // must fail cleanly rather than silently becoming a sequence.
        for (const source of ["!-1", "!1.5"])
            await expect(runRule(vm, source)).rejects.toThrow();
    });

    testTest(
        test,
        "adjacency is required where it disambiguates",
        async (vm) => {
            for (const source of [
                '"," @(expr,)', // blank before ssep @
                '"," . expr+', // blanks around joined dot
                '",". expr+',
                '%tag = "a"', // blank before keyword =
                '%tag="a" / "b"', // blanks around keyword option /
            ])
                await expect(runRule(vm, source)).rejects.toThrow();
        },
    );
});

import { LinkedList_toArray } from "@r47onfire/game-math";
import { seq, Span } from "@r47onfire/nebula";
import { expect, test } from "bun:test";
import { COMBINATORS, sourceSnippet } from "../src";
import { evalIn, testTest, vfs } from "./utils";

const runMain = async (vm: any, name: string, src: string) => {
    const task = vm.startThread(new URL(`test:///${name}`), src);
    let error: any;
    task.on("error", (e: any) => (error = e));
    await vm.waitForAll();
    if (error) throw error;
    return task.result;
};

const SHOUT = [
    'let g = import "core:grammar"',
    'let e = [def: g.seq(g.kw("keyword", "shout"), g.rule("blank"), g.lit(":"), g.rule("blank"), g.rule("expr")), run: fn(node) 42 end]',
    "g.grammar().shout = e",
    'g.grammar().block_expr += g.before(g.rule_selector("strong_block"), g.rule("shout"))',
].join("\n");

testTest(
    test,
    "define a rule and use it later in the same module",
    async (vm) => {
        const mod = await runMain(
            vm,
            "shout.bk",
            SHOUT + "\nlet answer = shout: 1 + 2",
        );
        expect(mod.get("answer")).toBe(42);
        expect(mod.patches.map((p: any) => p.op)).toEqual([
            "addRule",
            "addAlt",
        ]);
    },
);

testTest(test, "addRule is strict", (vm) => {
    expect(() =>
        evalIn(
            vm,
            'let g = import "core:grammar"\ng.grammar().expr = g.kw("keyword", "x")',
        ),
    ).toThrow("backolon.grammar.rule_exists");
});

testTest(test, "removeAlt, del rule, attrs, replace, override", (vm) => {
    const out = evalIn(
        vm,
        [
            'let g = import "core:grammar"',
            'g.grammar().temp = g.kw("keyword", "temp")',
            'g.grammar().temp.attrs = [doc: "a temp rule"]',
            "let doc = g.grammar().temp.attrs.doc",
            'g.grammar().temp.replace(g.kind_selector("keyword"), g.kw("keyword", "tmp"))',
            'g.grammar().temp.override(g.kw("keyword", "t"))',
            "del g.grammar().temp",
            "doc",
        ].join("\n"),
    );
    expect(out).toBe("a temp rule");
    expect(() =>
        evalIn(
            vm,
            'let g = import "core:grammar"\ng.grammar().logical_and -= g.payload_selector("and")\n1',
        ),
    ).not.toThrow();
});

testTest(test, "import alone does not apply patches; use does", async (vm) => {
    vfs(vm, { "test:///shout-lib.bk": SHOUT });
    const mod = await runMain(
        vm,
        "uses-shout.bk",
        [
            'let lib = use import "test:///shout-lib.bk"',
            "let answer = shout: 1",
        ].join("\n"),
    );
    expect(mod.get("answer")).toBe(42);
});

testTest(test, "we got everything, right?", async (vm) => {
    const factory = await import("../nebula/src/combinatorFactory.ts" as any);
    expect(Object.keys(COMBINATORS).sort()).toEqual(
        Object.keys(factory).sort(),
    );
    const g = evalIn(vm, 'import("core:grammar")');
    for (const name of Object.keys(COMBINATORS))
        expect(typeof g.get(name)).toBe("function");
    expect(seq).toBe(COMBINATORS.seq);
});

const KNIGHT = [
    'let g = use import "core:grammar"',
    "let kg = g.Grammar::()",
    "kg.rules.blank = \\rule{;/(?:\\s|#[^\\n]*(?:\\n|$))*/}",
    'kg.rules.k_expr = \\rule{blank (k_atom | "+" k_expr k_expr) blank}',
    "kg.rules.k_atom = \\rule{#atom=(/[a-z]+/)}",
].join("\n");

testTest(test, "parse with a named rule of the module grammar", async (vm) => {
    const mod = await runMain(
        vm,
        "parse-rule.bk",
        [
            'let g = import "core:grammar"',
            'let tree = g.parse("1 + 2", "sum")',
            'let whole = g.parse("1 + 2")',
        ].join("\n"),
    );
    expect(mod.get("tree").type).toBe("add");
    expect(mod.get("tree").children).toHaveLength(2);
    expect(mod.get("whole").type).toBe("exprs");
});

testTest(
    test,
    "parse rejects bad input, trailing text, unknown rules",
    async (vm) => {
        for (const [name, src, message] of [
            [
                "parse-bad.bk",
                'g.parse("(1 +", "expr")',
                "backolon.syntax.unexpected_eof",
            ],
            [
                "parse-trailing.bk",
                'g.parse("1 2", "int")',
                "backolon.syntax.trailing",
            ],
            [
                "parse-norule.bk",
                'g.parse("1", "nope")',
                "backolon.grammar.no_such_rule",
            ],
        ] as const)
            await expect(
                runMain(
                    vm,
                    name,
                    'let g = import "core:grammar"\nlet t = ' + src,
                ),
            ).rejects.toThrow(message);
    },
);

testTest(test, "isolated Grammar parses a Knight-like fragment", async (vm) => {
    const mod = await runMain(
        vm,
        "knight-fragment.bk",
        KNIGHT +
            '\nlet tree = kg.parse("+ foo # comment\\n bar", "k_expr")' +
            "\nlet described = g.describe_combinator(kg.rules.k_expr.entry.def)",
    );
    const tree = mod.get("tree");
    expect(tree.type).toBe("k_expr");
    // condensed: blank dropped, "+" text leaf, then the two sub-expressions
    expect(tree.children.map((c: any) => c.type ?? c.text)).toEqual([
        "+",
        "k_expr",
        "k_expr",
    ]);
    expect(tree.children[1].children[0].type).toBe("k_atom");
    expect(tree.children[1].children[0].children[0].text).toBe("foo");
    expect(mod.get("described")).toContain("k_atom");
});

testTest(
    test,
    "isolated Grammar does not pollute the module grammar",
    async (vm) => {
        const mod = await runMain(
            vm,
            "isolated.bk",
            KNIGHT +
                "\nlet before = #__module__.patches" +
                '\nlet tree = kg.parse("foo", "k_expr")' +
                // k_expr is not a rule of this module, and defining it in kg
                // recorded no patch here
                "\nlet after = #__module__.patches",
        );
        expect(mod.get("after")).toBe(mod.get("before"));
        await expect(
            runMain(
                vm,
                "isolated-leak.bk",
                KNIGHT + '\nlet t = g.parse("foo", "k_expr")',
            ),
        ).rejects.toThrow("backolon.grammar.no_such_rule");
        // and a fresh Grammar has none of kg's rules
        await expect(
            runMain(
                vm,
                "isolated-fresh.bk",
                KNIGHT + '\nlet t = g.Grammar::().parse("foo", "k_expr")',
            ),
        ).rejects.toThrow("backolon.grammar.no_such_rule");
    },
);

testTest(test, "Grammar from entries, describe round-trip", async (vm) => {
    const mod = await runMain(
        vm,
        "grammar-entries.bk",
        [
            'let g = use import "core:grammar"',
            "let kg = g.Grammar::([word: \\rule{/[a-z]+/}, pair: \\rule{word word}])",
            "kg.rules.blank = \\rule{;/\\s*/}",
            'let tree = kg.parse("foo bar", "pair")',
            "let text = g.describe_combinator(kg.rules.pair.entry.def)",
            "let again = g.parse_combinator(text)",
            "let same = g.describe_combinator(again) == text",
        ].join("\n"),
    );
    expect(mod.get("tree").type).toBe("pair");
    expect(mod.get("same")).toBe(true);
    await expect(
        runMain(
            vm,
            "grammar-bad-entry.bk",
            'let g = import "core:grammar"\nlet kg = g.Grammar::([a: 42])',
        ),
    ).rejects.toThrow("backolon.grammar.not_an_entry");
    await expect(
        runMain(
            vm,
            "grammar-missing-ref.bk",
            'let g = use import "core:grammar"\nlet kg = g.Grammar::([a: \\rule{missing}])\nlet t = kg.parse("x", "a")',
        ),
    ).rejects.toThrow("backolon.grammar.no_such_rule");
});

testTest(test, "invalid input points into the parsed text", async (vm) => {
    let error: any;
    try {
        await runMain(
            vm,
            "knight-invalid.bk",
            KNIGHT + '\nlet tree = kg.parse("+ foo ) bar", "k_expr")',
        );
    } catch (e) {
        error = e;
    }
    expect(error?.message).toBe("backolon.syntax.trailing");
    expect(error?.offense[0]).toBe('"bar"');
    const frame = LinkedList_toArray(error.traceback).find(
        (node: any) => node.leaf,
    ) as any;
    expect(frame.location.file.href).toMatch(/^grammar:\d+$/);
    // recorded on the VM, keyed by href: a reconstructed span naming
    // the same href (a different URL object) finds the same source
    expect(vm.sources[frame.location.file.href]).toBe("+ foo ) bar");
    const { begin, end, startLine, startCol, endLine, endCol } = frame.location;
    const snippet = sourceSnippet(
        vm.sources,
        new Span(
            new URL(frame.location.file.href),
            begin,
            end,
            startLine,
            startCol,
            endLine,
            endCol,
        ),
    );
    expect(snippet?.line).toBe("+ foo ) bar");
    expect(snippet?.carets).toContain("^");
    // the caret sits under the unconsumed tail, not the start
    expect(snippet!.carets.indexOf("^")).toBeGreaterThan(0);
});

testTest(
    test,
    "unexpected EOF and trailing text name what was expected",
    async (vm) => {
        const grab = async (name: string, src: string) => {
            let error: any;
            try {
                await runMain(vm, name, KNIGHT + src);
            } catch (e) {
                error = e;
            }
            const frame = LinkedList_toArray(error.traceback).find(
                (node: any) => node.leaf,
            ) as any;
            return {
                error,
                frame,
                snippet: sourceSnippet(vm.sources, frame.location),
            };
        };
        // EOF after a trailing newline frames the last line with text,
        // caret at its end, not the blank final line
        const eof = await grab(
            "knight-eof.bk",
            '\nlet tree = kg.parse("+ foo\\n", "k_expr")',
        );
        expect(eof.error?.message).toBe("backolon.syntax.unexpected_eof");
        expect(eof.error?.offense[0]).toBeTruthy();
        expect(eof.snippet?.line).toBe("+ foo");
        expect(eof.snippet?.carets).toBe("     ^");
        const trailing = await grab(
            "knight-trailing.bk",
            '\nlet tree = kg.parse("foo bar", "k_expr")',
        );
        expect(trailing.error?.message).toBe("backolon.syntax.trailing");
        expect(trailing.error?.offense[0]).toBe('"bar"');
        expect(trailing.snippet?.line).toBe("foo bar");
        expect(trailing.snippet?.carets).toBe("    ^^^");
    },
);

testTest(
    test,
    "isolated Grammar eval dispatches to run handlers with ctx",
    async (vm) => {
        const mod = await runMain(
            vm,
            "grammar-eval.bk",
            [
                'let g = use import "core:grammar"',
                "let kg = g.Grammar::()",
                "kg.rules.blank = \\rule{;/\\s*/}",
                "kg.rules.expr = \\rule{blank (atom | call) blank}",
                "kg.rules.atom = [def: \\rule{#atom=(/[a-z]+/)}, run: fn(node, ctx) ctx.env.(node.children.0.text) end]",
                // handler is Backolon code (eval of a Backolon form works,
                // despite the Knight rule also being named "call"); it jumps
                // back into Knight mode with ctx.eval / ctx.tail_eval, and
                // ctx carries the grammar and env it was dispatched with
                'kg.rules.call = [def: \\rule{"+" expr expr}, run: fn(node, ctx)',
                "    ctx.eval(node.children.1) + ctx.tail_eval(node.children.2) +",
                "        eval(`(1 + 2)) + (ctx.grammar == kg ? 0 : 100) +",
                "        (ctx.rules.call ? 0 : 100) +",
                '        (repr(ctx) == "<context>" ? 0 : 100)',
                "end]",
                "let env = [x: 10, y: 32]",
                'let answer = kg.eval(kg.parse("+ x y", "expr"), env)',
            ].join("\n"),
        );
        expect(mod.get("answer")).toBe(45);
    },
);

testTest(test, "ctx.tail_eval trampolines deep tail recursion", async (vm) => {
    const mod = await runMain(
        vm,
        "grammar-tail.bk",
        [
            'let g = use import "core:grammar"',
            "let kg = g.Grammar::()",
            "kg.rules.blank = \\rule{;/\\s*/}",
            "kg.rules.expr = \\rule{blank (num | down) blank}",
            "kg.rules.num = [def: \\rule{/\\d+/}, run: fn(node, ctx) ctx.env.n end]",
            'kg.rules.down = [def: \\rule{"D" expr}, run: fn(node, ctx)',
            "    ctx.env.n -= 1",
            "    ctx.env.n > 0 ? ctx.tail_eval(node) : 0",
            "end]",
            "let env = [n: 20000]",
            'let answer = kg.eval(kg.parse("D 0", "expr"), env)',
        ].join("\n"),
    );
    expect(mod.get("answer")).toBe(0);
    expect(mod.get("env").n).toBe(0);
});

testTest(
    test,
    "grammar mode does not leak into handler defaults or macro expansion",
    async (vm) => {
        const mod = await runMain(
            vm,
            "grammar-boundary.bk",
            [
                'let g = use import "core:grammar"',
                "let kg = g.Grammar::()",
                "kg.rules.blank = \\rule{;/\\s*/}",
                "kg.rules.expr = \\rule{blank (atom | add) blank}",
                // a rule named like a Backolon form type: handler defaults
                // and macro expansions are Backolon forms and must not
                // dispatch through it
                'kg.rules.add = [def: \\rule{"+" expr expr}, run: fn(node, ctx, x = 40 + 2) x end]',
                "let y = 7",
                "kg.rules.atom = [def: \\rule{/[a-z]+/}, run: fn(node, ctx)",
                "    macro(`y)",
                "end]",
                'let a = kg.eval(kg.parse("+ q q", "expr"), [:])',
                'let b = kg.eval(kg.parse("q", "expr"), [:])',
            ].join("\n"),
        );
        expect(mod.get("a")).toBe(42);
        expect(mod.get("b")).toBe(7);
    },
);

testTest(
    test,
    "module grammar extension handlers receive ctx too",
    async (vm) => {
        const mod = await runMain(
            vm,
            "grammar-ctx.bk",
            [
                'let g = use import "core:grammar"',
                "let x = 40",
                // ctx.env is the lexical environment the form was
                // evaluated in; ctx.eval evaluates a child there, and
                // ctx.eval(child, env) threads a replacement env to
                // the child's handler instead
                'g.grammar().outer = [def: \\rule{%keyword="outer" blank expr}, run: fn(node, ctx)',
                "    let kids = node.children |?> it.type != ()",
                "    ctx.eval(kids.(#kids - 1)) + (ctx.env.x == 40 ? 1 : 100) +",
                "        (ctx.scope == ctx.env ? 0 : 100) +",
                "        (ctx.grammar == ctx.module ? 0 : 100) +",
                "        (ctx.rules.outer ? 0 : 100)",
                "end]",
                'g.grammar().inner = [def: \\rule{%keyword="inner"}, run: fn(node, ctx) ctx.env.n end]',
                'g.grammar().threaded = [def: \\rule{%keyword="threaded" blank inner}, run: fn(node, ctx)',
                "    let kids = node.children |?> it.type != ()",
                "    ctx.eval(kids.(#kids - 1), [n: 5])",
                "end]",
                'g.grammar().block_expr += g.before(g.rule_selector("strong_block"), g.rule("outer"))',
                'g.grammar().block_expr += g.before(g.rule_selector("strong_block"), g.rule("threaded"))',
                "let a = outer x",
                "let b = threaded inner",
            ].join("\n"),
        );
        expect(mod.get("a")).toBe(41);
        expect(mod.get("b")).toBe(5);
    },
);

testTest(
    test,
    "ctx.eval errors are caught by a try around the call; env () is kept",
    async (vm) => {
        const mod = await runMain(
            vm,
            "grammar-ctx-try.bk",
            [
                'let g = use import "core:grammar"',
                "let kg = g.Grammar::()",
                "kg.rules.blank = \\rule{;/\\s*/}",
                "kg.rules.expr = \\rule{blank (atom | boom) blank}",
                "kg.rules.atom = [def: \\rule{/[a-z]+/}, run: fn(node, ctx) ctx.env == () ? 7 : missing_name end]",
                'kg.rules.boom = [def: \\rule{"!" expr}, run: fn(node, ctx)',
                "    try ctx.eval(node.children.1) catch e = NameError do 42 end end",
                "end]",
                'let a = kg.eval(kg.parse("q", "expr"), ())',
                'let b = kg.eval(kg.parse("! q", "expr"), [x: 1])',
            ].join("\n"),
        );
        // atom with env () answers 7 (null is a real env, not an
        // omitted one); boom's child raises NameError, caught by the
        // try around ctx.eval in boom's handler
        expect(mod.get("a")).toBe(7);
        expect(mod.get("b")).toBe(42);
    },
);

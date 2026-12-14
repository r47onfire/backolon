import * as nebula from "@r47onfire/nebula";
import { describe, expect, test } from "bun:test";
import { COMBINATORS } from "../src/runtime/stdlib/core/grammar";
import { evalIn, makeVMWithBuiltins, testTest, vfs } from "./utils";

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
    expect(nebula.seq).toBe(COMBINATORS.seq);
});

import { describe, expect, test } from "bun:test";
import { BackolonVM } from "../src";
import { evalIn, testTest, vfs } from "./utils";

const runMain = async (vm: BackolonVM, name: string, src: string) => {
    const task = vm.startThread(new URL(`test:///${name}`), src);
    let error: any;
    task.on("error", (e: any) => (error = e));
    await vm.waitForAll();
    if (error) throw error;
    return task.result;
};

describe("reader macros", () => {
    testTest(
        test,
        "unknown reader macro is a highlighted syntax error",
        (vm) => {
            let error: any;
            try {
                evalIn(vm, "\\foo{bar}");
            } catch (e) {
                error = e;
            }
            expect(error?.name).toBe("BSyntaxError");
            expect(error?.message).toBe("backolon.syntax.fatal");
            expect(error?.offense[0]).toBe("invalid reader macro");
            // frame spans \foo, pointing at the name after the backslash
            const frame = error?.traceback?.value;
            expect(frame?.location?.begin).toBe(1);
            expect(frame?.location?.end).toBe(4);
        },
    );

    testTest(
        test,
        "grammar() += \\grammar{...} adds all the rules",
        async (vm) => {
            const mod = await runMain(
                vm,
                "metagrammar.bk",
                [
                    'let g = use import "core:grammar"',
                    'g.grammar() += \\grammar{ shout ::= kw("shout") ":" expr }',
                    'g.grammar().block_expr += g.before(g.rule_selector("strong_block"), g.rule("shout"))',
                    "let answer = shout: 1 + 2",
                ].join("\n"),
            );
            expect(mod.get("answer")).toBe(3);
        },
    );

    testTest(
        test,
        "metagrammar alternation, postfix, grouping, separators",
        async (vm) => {
            const mod = await runMain(
                vm,
                "metagrammar2.bk",
                [
                    'let g = use import "core:grammar"',
                    "g.grammar() += \\grammar{",
                    '    shout ::= kw("shout") ":" expr;',
                    '    whisper ::= kw("whisper") ":" expr',
                    "}",
                    'g.grammar().block_expr += g.before(g.rule_selector("strong_block"), g.alt(g.rule("shout"), g.rule("whisper")))',
                    "let answer = whisper: 4 + 5",
                ].join("\n"),
            );
            expect(mod.get("answer")).toBe(9);
        },
    );

    testTest(test, "patchset += is atomic on duplicate", async (vm) => {
        expect(
            runMain(
                vm,
                "atomic.bk",
                [
                    'let g = use import "core:grammar"',
                    'g.grammar() += \\grammar{ fresh ::= "x"; expr ::= "y" }',
                ].join("\n"),
            ),
        ).rejects.toThrow("backolon.grammar.rule_exists");
    });

    testTest(test, "plain record += is an error", (vm) => {
        expect(() =>
            evalIn(
                vm,
                'let g = import "core:grammar"\ng.grammar() += [foo: 1]',
            ),
        ).toThrow("backolon.grammar.not_a_patchset");
    });

    testTest(
        test,
        "custom reader macro without braces, used across modules",
        async (vm) => {
            vfs(vm, {
                "test:///twice-lib.bk": [
                    'let g = import "core:grammar"',
                    'g.register_reader_macro("twice", [def: g.seq(g.rule("blank"), g.rule("expr")), run: fn(node) 42 end])',
                ].join("\n"),
            });
            const mod = await runMain(
                vm,
                "uses-twice.bk",
                [
                    'use import "test:///twice-lib.bk"',
                    "let answer = \\twice 1 + 2",
                ].join("\n"),
            );
            expect(mod.get("answer")).toBe(42);
        },
    );

    testTest(
        test,
        "reader macro dispatching to an existing rule",
        async (vm) => {
            const mod = await runMain(
                vm,
                "existing-rule.bk",
                [
                    'let g = import "core:grammar"',
                    'g.grammar().num_form = [def: g.seq(g.rule("blank"), g.rule("expr")), run: fn(node) 7 end]',
                    'g.register_reader_macro("num", "num_form")',
                    "let answer = \\num 7",
                ].join("\n"),
            );
            expect(mod.get("answer")).toBe(7);
        },
    );

    testTest(test, "reader macro in quasiquote position", async (vm) => {
        const mod = await runMain(
            vm,
            "quasi.bk",
            [
                'let g = import "core:grammar"',
                'g.register_reader_macro("twice", [def: g.seq(g.rule("blank"), g.rule("expr")), run: fn(node) 42 end])',
                "let answer = \\twice 1",
                "let tpl = { \\twice 2 }",
            ].join("\n"),
        );
        expect(mod.get("answer")).toBe(42);
    });

    testTest(test, "duplicate reader macro registration is an error", (vm) => {
        expect(() =>
            evalIn(
                vm,
                [
                    'let g = import "core:grammar"',
                    'g.register_reader_macro("twice", "int")',
                    'g.register_reader_macro("twice", "int")',
                ].join("\n"),
            ),
        ).toThrow("backolon.grammar.rule_exists");
    });
});

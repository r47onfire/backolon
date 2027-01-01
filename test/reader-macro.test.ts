import { describe, expect, test } from "bun:test";
import { BackolonVM, BSyntaxError } from "../src";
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
            expect(error).toBeInstanceOf(BSyntaxError);
            expect(error?.message).toBe("backolon.syntax.fatal");
            expect(error?.offense[0]).toBe("unknown reader macro");
            // frame spans the backslash where the macro name was expected
            const frame = error?.traceback?.value;
            expect(frame?.location?.begin).toBe(0);
            expect(frame?.location?.end).toBe(1);
        },
    );

    testTest(
        test,
        "\\rule{...} returns a combinator for patches",
        async (vm) => {
            const mod = await runMain(
                vm,
                "metagrammar.bk",
                [
                    'let g = use import "core:grammar"',
                    'g.grammar().shout = \\rule{ kw("shout") ":" expr }',
                    'g.grammar().block_expr += g.before(g.rule_selector("strong_block"), \\rule{ shout })',
                    "let answer = shout: 1 + 2",
                ].join("\n"),
            );
            expect(mod.get("answer")).toBe(3);
        },
    );

    testTest(
        test,
        "metagrammar alternation, postfix, grouping, calls",
        async (vm) => {
            const mod = await runMain(
                vm,
                "metagrammar2.bk",
                [
                    'let g = use import "core:grammar"',
                    'g.grammar().shout = \\rule{ kw("shout") ":" expr }',
                    'g.grammar().whisper = \\rule{ kw("whisper") ":" (expr | "nothing")? }',
                    'g.grammar().block_expr += g.before(g.rule_selector("strong_block"), \\rule{ shout | whisper })',
                    "let answer = whisper: 4 + 5",
                ].join("\n"),
            );
            expect(mod.get("answer")).toBe(9);
        },
    );

    testTest(test, "\\rule in addAlt and entry record def", async (vm) => {
        const mod = await runMain(
            vm,
            "rule-patches.bk",
            [
                'let g = use import "core:grammar"',
                'g.grammar().shout = [def: \\rule{ kw("shout") ":" expr }, run: fn(node) 42 end]',
                'g.grammar().block_expr += g.before(g.rule_selector("strong_block"), \\rule{ shout })',
                "let answer = shout: 1",
            ].join("\n"),
        );
        expect(mod.get("answer")).toBe(42);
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

    testTest(
        test,
        "import-from idiom destructures a lazy builtin module",
        async (vm) => {
            const mod = await runMain(
                vm,
                "import-from.bk",
                [
                    'let [`register_reader_macro:, `seq:, `rule:] = import "core:grammar"',
                    'register_reader_macro("twice", [def: seq(rule("blank"), rule("expr")), run: fn(node) 42 end])',
                    "let answer = \\twice 1 + 2",
                ].join("\n"),
            );
            expect(mod.get("answer")).toBe(42);
        },
    );

    testTest(
        test,
        "import-from idiom destructures a script module, alias and nested",
        async (vm) => {
            vfs(vm, {
                "test:///lib.bk":
                    "let answer = 42\nlet nested = [x: 7]\nexport [`answer:, `nested:]",
            });
            const mod = await runMain(
                vm,
                "import-from-script.bk",
                [
                    'let [`answer:, `nested: [`x:]] = import "test:///lib.bk"',
                    "let total = answer + x",
                ].join("\n"),
            );
            expect(mod.get("total")).toBe(49);
        },
    );

    testTest(test, "destructuring a missing module member errors", (vm) => {
        expect(() =>
            evalIn(vm, 'let [`nope:] = import "core:grammar"'),
        ).toThrow("backolon.eval.no_attribute");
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

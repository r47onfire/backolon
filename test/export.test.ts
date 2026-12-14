import { describe, expect, test } from "bun:test";
import { AttributeError, BackolonVM, moduleHelper } from "../src";
import { evalIn, testTest, vfs } from "./utils";

const runMain = async (vm: BackolonVM, name: string, src: string) => {
    const task = vm.startThread(new URL(`test:///${name}`), src);
    let error: any;
    task.on("error", (e: any) => (error = e));
    await vm.waitForAll();
    if (error) throw error;
    return task.result;
};

const LIB = [
    "let secret = 1",
    "let pub = 2",
    "export pub",
    "let get_secret = fn() secret",
    "export [`get_secret:]",
].join("\n");

describe("export", () => {
    testTest(
        test,
        "exported members accessible, locals are not",
        async (vm) => {
            vfs(vm, { "test:///lib.bk": LIB });
            const mod = await runMain(
                vm,
                "main1.bk",
                'let m = import "test:///lib.bk"\nlet a = m.pub\nlet b = m.get_secret()',
            );
            expect(mod.get("a")).toBe(2);
            // internal access to the local still works
            expect(mod.get("b")).toBe(1);
            expect(() =>
                evalIn(vm, 'let m = import "test:///lib.bk"\nm.secret'),
            ).toThrow(new AttributeError("backolon.eval.not_exported"));
        },
    );

    testTest(test, "nonexistent member is still no_attribute", (vm) => {
        vfs(vm, { "test:///lib.bk": LIB });
        expect(() =>
            evalIn(vm, 'let m = import "test:///lib.bk"\nm.nope'),
        ).toThrow("backolon.eval.no_attribute");
    });

    testTest(test, "no export calls exports nothing", (vm) => {
        vfs(vm, { "test:///plain.bk": "let x = 5" });
        expect(() =>
            evalIn(vm, 'let m = import "test:///plain.bk"\nm.x'),
        ).toThrow("backolon.eval.not_exported");
    });

    testTest(
        test,
        "destructuring a non-exported member errors distinctly",
        (vm) => {
            vfs(vm, { "test:///lib.bk": LIB });
            expect(() =>
                evalIn(vm, 'let [`secret:] = import "test:///lib.bk"'),
            ).toThrow("backolon.eval.not_exported");
            expect(
                evalIn(vm, 'let [`pub:] = import "test:///lib.bk"\npub'),
            ).toBe(2);
        },
    );

    testTest(
        test,
        "export forms: list of refs and quoted names",
        async (vm) => {
            vfs(vm, {
                "test:///forms.bk": [
                    "let a = 1",
                    "let b = 2",
                    "let c = 3",
                    "export [&a, `b]",
                    "export `c",
                ].join("\n"),
            });
            const mod = await runMain(
                vm,
                "main2.bk",
                'let m = import "test:///forms.bk"\nlet total = m.a + m.b + m.c',
            );
            expect(mod.get("total")).toBe(6);
        },
    );

    testTest(test, "exporting a non-module-level variable errors", (vm) => {
        expect(() =>
            evalIn(vm, "let f = fn()\n    let x = 1\n    export x\nend\nf()"),
        ).toThrow("backolon.export.not_module_level");
        expect(() => evalIn(vm, "export 5")).toThrow("backolon.export.invalid");
    });

    testTest(
        test,
        "grammar.bk utils are local, \\rule still works",
        async (vm) => {
            expect(() =>
                evalIn(vm, 'let g = import "core:grammar"\ng.named_children'),
            ).toThrow("backolon.eval.not_exported");
            expect(() =>
                evalIn(vm, 'let [`leaf_text:] = import "core:grammar"'),
            ).toThrow("backolon.eval.not_exported");
            const mod = await runMain(
                vm,
                "shout.bk",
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
        "moduleHelper exports default to all native bindings",
        (vm) => {
            moduleHelper(
                vm,
                "core:hosty",
                { shown: 1, hidden: 2 },
                {},
                undefined,
                ["shown"],
            );
            expect(evalIn(vm, 'let m = import "core:hosty"\nm.shown')).toBe(1);
            expect(() =>
                evalIn(vm, 'let m = import "core:hosty"\nm.hidden'),
            ).toThrow("backolon.eval.not_exported");
            moduleHelper(vm, "core:hosty2", { x: 3 });
            expect(evalIn(vm, 'let m = import "core:hosty2"\nm.x')).toBe(3);
        },
    );

    testTest(test, "reserved dunders stay accessible", (vm) => {
        vfs(vm, { "test:///lib.bk": LIB });
        expect(
            String(evalIn(vm, 'let m = import "test:///lib.bk"\nm.__name__')),
        ).toBe("test:///lib.bk");
    });
});

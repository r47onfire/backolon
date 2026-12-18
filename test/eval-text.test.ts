import { describe, expect, test } from "bun:test";
import { BTypeError, NameError, StackEntryKind } from "../src";
import { makeVMWithBuiltins } from "./utils";

describe("evalText (REPL cells)", () => {
    test("bindings persist across cells, last value returns", async () => {
        const vm = makeVMWithBuiltins();
        const mod = vm.createAndCacheModule(new URL("repl:main"), null);
        expect(
            await vm.evalText(mod, new URL("repl:cell-1"), "let x = 41"),
        ).toBe(41);
        expect(await vm.evalText(mod, new URL("repl:cell-2"), "x + 1")).toBe(
            42,
        );
    });

    test("errors carry the traceback they were raised with", async () => {
        const vm = makeVMWithBuiltins();
        const mod = vm.createAndCacheModule(new URL("repl:main"), null);
        let caught: unknown;
        try {
            await vm.evalText(
                mod,
                new URL("repl:cell-1"),
                "let f = fn(n) n + missing\nf(1)",
            );
        } catch (e) {
            caught = e;
        }
        expect(caught).toBeInstanceOf(NameError);
        const frame = (caught as NameError).traceback?.value;
        expect(frame?.leaf).toBeTrue();
        if (frame?.leaf) {
            expect(frame.location.file.href).toBe("repl:cell-1");
            // innermost frame is where it was raised, in the body...
            expect(frame.location.startLine).toBe(0);
        }
        // ...then, past the intervening control-flow frames, the lambda
        // frame at the call site, on the second line
        let node = (caught as NameError).traceback?.next;
        while (node?.value.leaf && node.value.kind !== StackEntryKind.FUNCTION)
            node = node.next;
        const outer = node?.value;
        expect(outer?.leaf).toBeTrue();
        if (outer?.leaf) expect(outer.location.startLine).toBe(1);
    });

    test("a top-level error still gets a traceback entry", async () => {
        const vm = makeVMWithBuiltins();
        const mod = vm.createAndCacheModule(new URL("repl:main"), null);
        let caught: unknown;
        try {
            await vm.evalText(mod, new URL("repl:cell-1"), '"hi" 1');
        } catch (e) {
            caught = e;
        }
        const frame = (caught as BTypeError).traceback?.value;
        expect(frame?.leaf).toBeTrue();
        if (frame?.leaf) expect(frame.location.startLine).toBe(0);
    });

    test("unwrap errors blame the producing form, not the unwrapper", async () => {
        const vm = makeVMWithBuiltins();
        const mod = vm.createAndCacheModule(new URL("repl:main"), null);
        for (const src of ["nonexistent()", "nonexistent"]) {
            let caught: unknown;
            try {
                await vm.evalText(mod, new URL("repl:cell-1"), src);
            } catch (e) {
                caught = e;
            }
            expect(caught).toBeInstanceOf(NameError);
            const frame = (caught as NameError).traceback?.value;
            if (frame?.leaf) {
                // innermost frame is the name, spanning just the name --
                // not the whole call that unwrapped it
                expect(frame.name).toBe("name");
                expect(frame.kind).toBe(StackEntryKind.CONTROL_FLOW);
                expect(frame.location.begin).toBe(0);
                expect(frame.location.end).toBe("nonexistent".length);
            } else expect.unreachable();
        }
    });

    test("trailing sep does not overwrite the result", async () => {
        const vm = makeVMWithBuiltins();
        const mod = vm.createAndCacheModule(new URL("repl:main"), null);
        expect(await vm.evalText(mod, new URL("repl:cell-1"), "1 + 2\n")).toBe(
            3,
        );
        expect(await vm.evalText(mod, new URL("repl:cell-2"), "1 + 2;")).toBe(
            3,
        );
        expect(
            await vm.evalText(
                mod,
                new URL("repl:cell-3"),
                "1 + 2\n## comment\n\n;  \n",
            ),
        ).toBe(3);
    });

    test("a lambda takes the name it is bound to", async () => {
        const vm = makeVMWithBuiltins();
        const mod = vm.createAndCacheModule(new URL("repl:main"), null);
        await vm.evalText(mod, new URL("repl:cell-1"), "let f = fn() f()");
        expect(
            await vm.evalText(mod, new URL("repl:cell-2"), "f.__name__"),
        ).toBe("f");
    });

    test("a runaway loop can be interrupted", async () => {
        const vm = makeVMWithBuiltins();
        const mod = vm.createAndCacheModule(new URL("repl:main"), null);
        let stop = false;
        setTimeout(() => (stop = true), 50);
        await expect(
            vm.evalText(mod, new URL("repl:cell-1"), "while true", () => stop),
        ).rejects.toThrow();
    });

    test("unbounded non-tail recursion is a RecursionError", async () => {
        const vm = makeVMWithBuiltins();
        const mod = vm.createAndCacheModule(new URL("repl:main"), null);
        expect(
            vm.evalText(
                mod,
                new URL("repl:cell-1"),
                "let f = fn() f() + 1\nf()",
            ),
        ).rejects.toThrow("backolon.eval.recursion_limit");
    });

    test("unparseable trailing text is a syntax error", async () => {
        const vm = makeVMWithBuiltins();
        const mod = vm.createAndCacheModule(new URL("repl:main"), null);
        expect(
            vm.evalText(mod, new URL("repl:cell-1"), "let f = fn() f()\nf("),
        ).rejects.toThrow("backolon.syntax.unparsed");
    });

    test("pathological input aborts", async () => {
        const vm = makeVMWithBuiltins();
        const mod = vm.createAndCacheModule(new URL("repl:main"), null);
        await expect(
            vm.evalText(mod, new URL("repl:cell-1"), "f(fn(x)\n".repeat(50)),
        ).rejects.toThrow("backolon.syntax.fatal");
    });

    test("let with no binding is a syntax error, not an assignment", async () => {
        const vm = makeVMWithBuiltins();
        const mod = vm.createAndCacheModule(new URL("repl:main"), null);
        await expect(
            vm.evalText(mod, new URL("repl:cell-1"), "let = 5"),
        ).rejects.toThrow("backolon.syntax.unparsed");
    });
});

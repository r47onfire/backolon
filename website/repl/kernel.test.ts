import { describe, expect, test } from "bun:test";
import { inArray, outArray, replModule, resetKernel, vm } from "./kernel";

const run = (text: string) =>
    vm.evalText(replModule, new URL("repl:cell-1"), text);

describe("resetKernel", () => {
    test("clears variables and In/Out", async () => {
        resetKernel();
        expect(await run("let answer = 41\nanswer + 1")).toBe(42);
        inArray[1] = "answer + 1";
        outArray[1] = 42;
        const oldVm = vm;
        resetKernel();
        expect(vm).not.toBe(oldVm);
        expect(inArray).toEqual([null]);
        expect(outArray).toEqual([null]);
        await expect(run("answer")).rejects.toThrow();
        // the fresh kernel still works, In/Out reserved again
        expect(await run("[In, Out]")).toEqual([[null], [null]]);
    });

    test("clears script audit hooks and the module cache", async () => {
        resetKernel();
        const log: string[] = [];
        replModule.reserve("log", log);
        await run(
            [
                'let sys = import("core:sys")',
                "sys.add_audit_hook(fn(e, a) log.push e)",
                'import("core:math")',
                'sys.audit("before-reset")',
            ].join("\n"),
        );
        expect(log).toEqual(["before-reset"]);
        const mathBefore = vm.modules["core:math"];
        expect(mathBefore).toBeDefined();
        resetKernel();
        // lazy core modules are re-registered by the VM constructor,
        // but they are fresh module objects, not the cached ones
        expect(vm.modules["core:math"]).not.toBe(mathBefore);
        await run('import("core:sys").audit("after-reset")');
        expect(log).toEqual(["before-reset"]);
    });
});

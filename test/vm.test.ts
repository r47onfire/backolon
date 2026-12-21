import type { CSTNode } from "@r47onfire/nebula";
import { describe, expect, test } from "bun:test";
import { Task, type Context, type TaskGen, type WrapperClass } from "../src";
import { TestVM } from "./utils";

/** A task that records every value evaluation produces on its VM. */
class CountingTask extends Task {
    override *eval(
        form: CSTNode<any>,
        ctx: Context,
        wrappers: readonly WrapperClass[],
    ): TaskGen<any> {
        const value = yield* super.eval(form, ctx, wrappers);
        const vm = this.vm as CountingVM;
        // createTask runs during the BackolonVM constructor, before
        // subclass fields initialize: record lazily.
        (vm.seen ??= []).push(value);
        (vm.taskIds ??= []).push(this.id);
        return value;
    }
}

class CountingVM extends TestVM {
    declare seen: any[];
    declare taskIds: string[];
    constructor() {
        super(false);
    }
    override createTask(id: string, priority: number): Task {
        return new CountingTask(this, id, priority);
    }
}

describe("BackolonVM.createTask", () => {
    test("every VM-started task goes through the hook", async () => {
        const vm = new CountingVM();
        // the builtins load in the constructor already used it
        expect(vm.taskIds).toContain("__builtins__");
        const before = vm.seen.length;
        expect(vm.evalStr("1 + 2")).toBe(3);
        expect(vm.seen.length).toBeGreaterThan(before);
        expect(vm.seen).toContain(3);
        // call() and evalText() tasks too
        const f = vm.evalStr("fn(x) x * 2");
        expect(vm.call(f, undefined, [21], vm.builtins)).toBe(42);
        expect(vm.seen).toContain(42);
        const mod = vm.createAndCacheModule(new URL("test:///cell.bk"), null);
        expect(
            await vm.evalText(mod, new URL("test:///cell.bk"), "6 * 7"),
        ).toBe(42);
        // startThread module load
        const task = vm.startThread(new URL("test:///main.bk"), "let x = 1");
        await vm.waitForAll();
        expect(task).toBeInstanceOf(CountingTask);
        expect(task.done).toBeTrue();
    });

    test("a Task subclass can sandbox return values", () => {
        class Secret {}
        class SandboxTask extends Task {
            override *eval(
                form: CSTNode<any>,
                ctx: Context,
                wrappers: readonly WrapperClass[],
            ): TaskGen<any> {
                const value = yield* super.eval(form, ctx, wrappers);
                if (value instanceof Secret) throw new Error("nope");
                return value;
            }
        }
        class SandboxVM extends TestVM {
            constructor() {
                super(false);
            }
            override createTask(id: string, priority: number): Task {
                return new SandboxTask(this, id, priority);
            }
        }
        const vm = new SandboxVM();
        expect(vm.evalStr("1 + 1")).toBe(2);
        expect(() => vm.evalStr("secret", { secret: new Secret() })).toThrow(
            "nope",
        );
    });
});

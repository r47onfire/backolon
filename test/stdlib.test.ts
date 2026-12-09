import { parseToCST } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { describe, expect, spyOn, test } from "bun:test";
import {
    BackolonVM,
    Context,
    Finder,
    Importer,
    IndexResolver,
    Module,
    NotImplemented,
    Task,
    TaskGen,
} from "../src";

/**
 * A finder that serves nothing: it claims it can load every file, and then says
 * the file doesn't exist.
 */
class NullFinder extends Finder {
    match(url: URL) {
        return this;
    }
    *stat() {
        return false;
    }
}

class TestVM extends BackolonVM {
    output: any[][] = [];
    *printhook(
        ctx: Context,
        items: unknown[],
        stream?: unknown,
    ): TaskGen<void> {
        this.output.push(items);
    }
    *inputhook(
        ctx: Context,
        prompt?: unknown,
        stream?: unknown,
    ): TaskGen<string> {
        return "Input";
    }
}

/** A VM with its own standard builtins -- nothing replaced by hand. */
const makeVM = () =>
    new TestVM(new Importer(new IndexResolver(), [new NullFinder()]));

let n = 0;
const evalIn = (
    vm: BackolonVM,
    src: string,
    seeds: Record<string, any> = {},
    task?: Task,
) => {
    const url = new URL(`test:///mod${n++}.bk`);
    const mod = vm.createAndCacheModule(url, null);
    for (const [name, value] of Object.entries(seeds)) mod.add(name, value);
    const t = task ?? new Task(vm, "test", 0);
    const form = condenseCST(
        parseToCST(src, url, 0, "exprs", t.grammar, "exprs"),
    );
    const gen = t.eval(form, new Context(t, mod, null, null), []);
    let step = gen.next();
    while (!step.done) step = gen.next(step.value);
    return step.value;
};

describe("core:builtins", () => {
    test("it exists", () => {
        const vm = makeVM();
        expect(vm.builtins).toBeInstanceOf(Module);
        expect(vm.builtins.id.href).toBe("core:builtins");
        expect(vm.getModule(new URL("core:builtins"))).toBe(vm.builtins);
        for (const name of [
            "import",
            "use",
            "print",
            "bool",
            "NotImplemented",
            "URL",
        ])
            expect(vm.builtins.get(name)[1]).toBeTrue();
    });
    test("bool", () => {
        const vm = makeVM();
        expect(evalIn(vm, "bool(0)")).toBeFalse();
        expect(evalIn(vm, "bool(1)")).toBeTrue();
        expect(evalIn(vm, "bool([])")).toBeFalse();
        expect(evalIn(vm, "bool([0])")).toBeTrue();
        expect(evalIn(vm, "bool('')")).toBeFalse();
    });
    test("NotImplemented", () => {
        const vm = makeVM();
        expect(evalIn(vm, "NotImplemented")).toBe(NotImplemented);
        expect(() => evalIn(vm, "bool(NotImplemented)")).toThrow(
            "backolon.eval.not_a_boolean",
        );
    });
    test("print", () => {
        const vm = makeVM();
        expect(evalIn(vm, 'print("hello", 42)')).toBeUndefined();
        expect(vm.output).toEqual([["hello", 42]]);
    });
    test("URL", () => {
        const vm = makeVM();
        const u = evalIn(vm, 'URL::("https://example.com/a/b")');
        expect(u).toBeInstanceOf(URL);
        expect(u.href).toBe("https://example.com/a/b");
        expect(
            evalIn(
                vm,
                'let base = URL::("https://example.com/a/b")\nURL::("../c", base).href',
            ),
        ).toBe("https://example.com/c");
    });
    describe("import and use", () => {
        test("import", () => {
            const vm = makeVM();
            const sys = vm.getModule(new URL("core:sys"))!;
            expect(evalIn(vm, 'import("core:sys")')).toBe(sys);
            expect(evalIn(vm, 'import(URL::("core:sys"))')).toBe(sys);
            expect(evalIn(vm, 'import("core:builtins")')).toBe(vm.builtins);
        });
        test("import string resolve", () => {
            const vm = makeVM();
            // nothing serves files in this harness, so a resolved relative
            // specifier fails as not-found (with the resolved URL), while a
            // non-string, non-URL specifier is a type error
            expect(() => evalIn(vm, 'import("./sibling")')).toThrow(
                "backolon.import.not_found",
            );
            expect(() => evalIn(vm, "import(5)")).toThrow(
                "backolon.import.specifier_type",
            );
        });
        test("sys.modules", () => {
            const vm = makeVM();
            const modules = evalIn(vm, 'import("core:sys").modules');
            expect(modules).toBe(vm.modules);
            expect(modules["core:sys"]).toBe(vm.getModule(new URL("core:sys")));
        });
        test("use", () => {
            const vm = makeVM();
            const task = new Task(vm, "test", 0);
            const patchModule = new Module([], new URL("test:///p.bk"), null);
            patchModule.patches.push({
                op: "removeAlt",
                rule: "logical_and",
                target: { payload: "and" },
            });
            task.memo = { sentinel: {} } as any;
            const before = task.grammar;
            evalIn(vm, "use(m)", { m: patchModule }, task);
            expect(task.grammar).not.toBe(before);
            expect(task.memo).toEqual({});
            expect(() => evalIn(vm, "use(5)")).toThrow(
                "backolon.import.use_type",
            );
        });
    });
});

describe("core:sys", () => {
    test("audit", () => {
        const vm = makeVM();
        const log: string[] = [];
        const o = { x: 42 };
        expect(
            evalIn(
                vm,
                [
                    'let sys = import("core:sys")',
                    "sys.add_audit_hook(fn(e, a) log.(#log) = e)",
                    "o.x",
                ].join("\n"),
                { o, log },
            ),
        ).toBe(o.x);
        expect(log).toEqual(["object_get_prop"]);
    });
    test("add_audit_hook", () => {
        const vm = makeVM();
        const events: string[] = [];
        vm.on("add_audit_hook", () => events.push("host"));
        evalIn(vm, 'import("core:sys").add_audit_hook(fn(e, a) 0)');
        expect(events).toEqual(["host"]);
    });
});

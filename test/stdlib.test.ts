import { donate, lookahead, op, parseToCST, rule } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { describe, expect, test } from "bun:test";
import {
    BackolonVM,
    Context,
    Finder,
    Importer,
    IndexResolver,
    makeFormFunc,
    Module,
    NotImplemented,
    type PatchOp,
    Task,
    TaskGen,
} from "../src";

/**
 * A finder that serves nothing: it claims it can load every file, and then says
 * the file doesn't exist.
 */
class NullFinder extends Finder {
    match() {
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
        parseToCST(src, url, 0, "exprs", mod.grammar, "exprs", "BAD", mod.memo),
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
            const patchModule = new Module([], new URL("test:///p.bk"), null);
            patchModule.patches.push({
                op: "removeAlt",
                rule: "logical_and",
                target: { payload: "and" },
            });
            // the grammar and memo that change are the calling module's
            const mod = vm.createAndCacheModule(new URL("test:///u.bk"), null);
            mod.add("m", patchModule);
            mod.memo = { sentinel: {} } as any;
            const before = mod.grammar;
            const task = new Task(vm, "test", 0);
            const gen = task.eval(
                condenseCST(
                    parseToCST(
                        "use(m)",
                        mod.id,
                        0,
                        "exprs",
                        mod.grammar,
                        "exprs",
                        "BAD",
                        mod.memo,
                    ),
                ),
                new Context(task, mod, null, null),
                [],
            );
            let step = gen.next();
            while (!step.done) step = gen.next(step.value);
            expect(mod.grammar).not.toBe(before);
            expect(mod.memo).toEqual({});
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
    test("platform information", () => {
        const vm = makeVM();
        const sys = vm.getModule(new URL("core:sys"))!;
        expect(sys.get("platform")[0]).toBe(process.platform);
        expect(evalIn(vm, 'import("core:sys").platform')).toBe(
            process.platform,
        );
        const order = sys.get("byteorder")[0];
        expect(["little", "big"]).toContain(order);
        expect(order).toBe(
            new Uint8Array(new Uint16Array([0x0102]).buffer)[0] === 0x02
                ? "little"
                : "big",
        );
        const implementation = sys.get("implementation")[0];
        expect(implementation.name).toBe("backolon");
        expect(typeof implementation.version).toBe("string");
        expect(evalIn(vm, 'import("core:sys").implementation.name')).toBe(
            "backolon",
        );
    });
    test("features is the Lisp-style trait set", () => {
        const vm = makeVM();
        const sys = vm.getModule(new URL("core:sys"))!;
        const features = sys.get("features")[0];
        expect(features).toBeInstanceOf(Set);
        expect(features.has("backolon")).toBe(true);
        expect(features.has(process.platform)).toBe(true);
        // and a script tests membership the same way
        expect(evalIn(vm, '"backolon" in import("core:sys").features')).toBe(
            true,
        );
        expect(evalIn(vm, '"win32" in import("core:sys").features')).toBe(
            process.platform === "win32",
        );
    });
    test("the host information comes from the VM, not the stdlib", () => {
        class OtherVM extends TestVM {
            override hostInfo() {
                return { runtime: "game", platform: "console", arch: "wasm" };
            }
        }
        const vm = new OtherVM(
            new Importer(new IndexResolver(), [new NullFinder()]),
        );
        const sys = vm.getModule(new URL("core:sys"))!;
        expect(sys.get("platform")[0]).toBe("console");
        const features = sys.get("features")[0];
        expect(features.has("console")).toBe(true);
        expect(features.has("wasm")).toBe(true);
        expect(features.has("game")).toBe(true);
    });
});

describe("interleaved module loading", () => {
    // a syntax module adding a >< (average) precedence level above term,
    // the same patch as the grammar-patch tests
    const avgOps: PatchOp[] = [
        {
            op: "addRule",
            name: "avg",
            entry: {
                def: op("operator", "><"),
                run: makeFormFunc(function* (ctx, node) {
                    const { 0: leftNode, 1: rightNode } = node.children!;
                    const left = yield* ctx.task.eval(leftNode!, ctx, []);
                    const right = yield* ctx.task.eval(rightNode!, ctx, []);
                    return (left + right) / 2;
                }),
            },
        },
        {
            op: "insertAbove",
            above: "term",
            name: "avg_level",
            entry: {
                def: rule(
                    "binary_op",
                    rule("term"),
                    donate(rule("avg")),
                    rule("avg_level"),
                    rule("term"),
                    lookahead(false, rule("assign_op")),
                ),
            },
        },
    ];
    const withAvgModule = (vm: BackolonVM) => {
        const mod = new Module([vm.builtins], new URL("test:///avg.bk"), null);
        mod.patches.push(...avgOps);
        vm.modules[mod.id.href] = mod;
        return mod;
    };
    const runMain = async (vm: BackolonVM, name: string, src: string) => {
        const task = vm.startThread(new URL(`test:///${name}`), src);
        await vm.waitForAll();
        expect(task.done).toBeTrue();
        return task.result as Module;
    };

    test("a use() mid-file changes how the rest of the file parses", async () => {
        const vm = makeVM();
        withAvgModule(vm);
        const mod = await runMain(
            vm,
            "interleaved.bk",
            [
                "let before = 40 + 2",
                'use(import("test:///avg.bk"))',
                "let answer = 2 >< 4",
            ].join("\n"),
        );
        expect(mod.get("before")[0]).toBe(42);
        expect(mod.get("answer")[0]).toBe(3);
    });

    test("without the use(), the same statement is not the new syntax", async () => {
        const vm = makeVM();
        withAvgModule(vm);
        // under the base grammar the >< has no meaning: the statement is
        // just `let answer = 2` and the rest is not a statement at all,
        // the same as whole-file loading behaved
        const mod = await runMain(vm, "nouse.bk", "let answer = 2 >< 4");
        expect(mod.get("answer")[0]).toBe(2);
    });
});

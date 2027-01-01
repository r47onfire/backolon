import { donate, lookahead, op, parseToCST, rule } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { describe, expect, test } from "bun:test";
import {
    BackolonVM,
    Context,
    LazyBuiltinModule,
    makeFormFunc,
    moduleHelper,
    Module,
    NotImplemented,
    type PatchOp,
    Task,
} from "../src";
import { evalIn, makeVMWithBuiltins, parseSource, TestVM, vfs } from "./utils";

describe("core:builtins", () => {
    test("it exists", () => {
        const vm = makeVMWithBuiltins();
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
            expect(vm.builtins.has(name)).toBeTrue();
    });
    test("bool", () => {
        const vm = makeVMWithBuiltins();
        expect(evalIn(vm, "bool(0)")).toBeFalse();
        expect(evalIn(vm, "bool(1)")).toBeTrue();
        expect(evalIn(vm, "bool([])")).toBeFalse();
        expect(evalIn(vm, "bool([0])")).toBeTrue();
        expect(evalIn(vm, "bool('')")).toBeFalse();
    });
    test("NotImplemented", () => {
        const vm = makeVMWithBuiltins();
        expect(evalIn(vm, "NotImplemented")).toBe(NotImplemented);
        expect(() => evalIn(vm, "bool(NotImplemented)")).toThrow(
            "backolon.eval.not_a_boolean",
        );
    });
    test("print", () => {
        const vm = makeVMWithBuiltins();
        expect(evalIn(vm, 'print("hello", 42)')).toBeUndefined();
        expect(vm.out).toEqual(["hello 42"]);
    });
    test("URL", () => {
        const vm = makeVMWithBuiltins();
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
            const vm = makeVMWithBuiltins();
            const sys = vm.getModule(new URL("core:sys"))!;
            expect(evalIn(vm, 'import("core:sys")')).toBe(sys);
            expect(evalIn(vm, 'import(URL::("core:sys"))')).toBe(sys);
            expect(evalIn(vm, 'import("core:builtins")')).toBe(vm.builtins);
        });
        test("import string resolve", () => {
            const vm = makeVMWithBuiltins();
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
        test("__argv__ is the import query, per module identity", () => {
            const vm = makeVMWithBuiltins();
            // the test finder keys files by full href, query included
            vfs(vm, {
                "test:///foo.bk?x=1&y=2": "let seen = __argv__.get('x')",
                "test:///foo.bk?x=9": "let seen = __argv__.get('x')",
                "test:///foo.bk": "let seen = __argv__.get('x')",
            });
            const a = evalIn(vm, 'import("test:///foo.bk?x=1&y=2")');
            const b = evalIn(vm, 'import("test:///foo.bk?x=9")');
            const c = evalIn(vm, 'import("test:///foo.bk")');
            // same path, different query: distinct modules, own __argv__
            expect(a).not.toBe(b);
            expect(a.get("seen")).toBe("1");
            expect(b.get("seen")).toBe("9");
            expect(c.get("seen")).toBeNull();
            expect(a.get("__argv__")).toBeInstanceOf(URLSearchParams);
            expect(a.get("__argv__").get("y")).toBe("2");
            expect(c.get("__argv__").toString()).toBe("");
            // same query again: cached, same module
            expect(evalIn(vm, 'import("test:///foo.bk?x=1&y=2")')).toBe(a);
        });
        test("__argv__ is unshadowable, like __name__", () => {
            const vm = makeVMWithBuiltins();
            vfs(vm, {
                "test:///shadow.bk?x=1": "let __argv__ = 5",
                "test:///assign.bk?x=1": "__argv__ = 5",
                "test:///shadow-name.bk": "let __name__ = 5",
            });
            expect(() => evalIn(vm, 'import("test:///shadow.bk?x=1")')).toThrow(
                "backolon.variable.unshadowable",
            );
            expect(() => evalIn(vm, 'import("test:///assign.bk?x=1")')).toThrow(
                "backolon.variable.readonly",
            );
            expect(() =>
                evalIn(vm, 'import("test:///shadow-name.bk")'),
            ).toThrow("backolon.variable.unshadowable");
        });
        test("sys.modules", () => {
            const vm = makeVMWithBuiltins();
            const modules = evalIn(vm, 'import("core:sys").modules');
            expect(modules).toBe(vm.modules);
            expect(modules["core:sys"]).toBe(vm.getModule(new URL("core:sys")));
        });
        test("use", () => {
            const vm = makeVMWithBuiltins();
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

describe("sorted", () => {
    test("numbers sort numerically, strings lexicographically", () => {
        const vm = makeVMWithBuiltins();
        // numeric order, not the lexicographic order JS sort() defaults to
        expect(evalIn(vm, "sorted([10, 2, 1, -3, 2.5, 2])")).toEqual([
            -3, 1, 2, 2, 2.5, 10,
        ]);
        expect(evalIn(vm, "sorted(['banana', 'apple', '10', '2'])")).toEqual([
            "10",
            "2",
            "apple",
            "banana",
        ]);
        expect(evalIn(vm, "sorted(range(5, 0, -1))")).toEqual([1, 2, 3, 4, 5]);
    });
    test("empty, single, and input not mutated", () => {
        const vm = makeVMWithBuiltins();
        expect(evalIn(vm, "[sorted([]), sorted([], reverse: yes)]")).toEqual([
            [],
            [],
        ]);
        expect(evalIn(vm, "sorted([42])")).toEqual([42]);
        expect(
            evalIn(vm, "let a = [3, 1, 2]\nlet b = sorted(a)\n[a, b]"),
        ).toEqual([
            [3, 1, 2],
            [1, 2, 3],
        ]);
    });
    test("key orders by the key, applied once per item", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                [
                    "let seen = []",
                    "let out = sorted(['bb', 'a', 'ccc'], key: fn(s)",
                    "    seen.push(s)",
                    "    #s",
                    "end)",
                    "[out, seen]",
                ].join("\n"),
            ),
        ).toEqual([
            ["a", "bb", "ccc"],
            ["bb", "a", "ccc"],
        ]);
        // key and reverse may also be given positionally
        expect(
            evalIn(vm, "sorted(['bb', 'a', 'ccc'], fn(s) #s end, yes)"),
        ).toEqual(["ccc", "bb", "a"]);
    });
    test("stable, including under reverse", () => {
        const vm = makeVMWithBuiltins();
        const data = "let data = [[1, 'a'], [0, 'b'], [1, 'c'], [0, 'd']]\n";
        // equal keys keep their original relative order...
        expect(evalIn(vm, data + "sorted(data, key: fn(p) p.0 end)")).toEqual([
            [0, "b"],
            [0, "d"],
            [1, "a"],
            [1, "c"],
        ]);
        // ...also when descending: reverse flips the comparison,
        // it does not reverse the ascending result
        expect(
            evalIn(vm, data + "sorted(data, key: fn(p) p.0 end, reverse: yes)"),
        ).toEqual([
            [1, "a"],
            [1, "c"],
            [0, "b"],
            [0, "d"],
        ]);
        expect(evalIn(vm, "sorted([3, 1, 2], reverse: yes)")).toEqual([
            3, 2, 1,
        ]);
    });
    test("orders by a custom __lt__", () => {
        const vm = makeVMWithBuiltins();
        const mk =
            "let mk = fn(x) [x: x, __lt__: fn(other) @x < other.x end] end\n";
        expect(
            evalIn(vm, mk + "sorted([mk(3), mk(1), mk(2)]) |*> it.x"),
        ).toEqual([1, 2, 3]);
        expect(
            evalIn(
                vm,
                mk + "sorted([mk(3), mk(1), mk(2)], reverse: yes) |*> it.x",
            ),
        ).toEqual([3, 2, 1]);
    });
});

describe("core:sort", () => {
    const algorithms = ["mergesort", "insertion_sort", "heapsort", "quicksort"];
    test("every algorithm sorts, with key and reverse", () => {
        const vm = makeVMWithBuiltins();
        for (const name of algorithms) {
            const call = (args: string) =>
                evalIn(vm, `let s = import "core:sort"\ns.${name}(${args})`);
            expect(call("[10, 2, 1, -3, 2.5, 2]")).toEqual([
                -3, 1, 2, 2, 2.5, 10,
            ]);
            expect(call("[]")).toEqual([]);
            expect(call("[42]")).toEqual([42]);
            expect(call("[3, 1, 2], reverse: yes")).toEqual([3, 2, 1]);
            expect(call("['bb', 'a', 'ccc'], key: fn(s) #s end")).toEqual([
                "a",
                "bb",
                "ccc",
            ]);
            // already sorted and reverse sorted inputs
            expect(call("range(20)")).toEqual(
                Array.from({ length: 20 }, (_, i) => i),
            );
            expect(call("range(20, 0, -1)")).toEqual(
                Array.from({ length: 20 }, (_, i) => i + 1),
            );
            // input is not mutated
            expect(
                evalIn(
                    vm,
                    `let s = import "core:sort"\nlet a = [3, 1, 2]\nlet b = s.${name}(a)\n[a, b]`,
                ),
            ).toEqual([
                [3, 1, 2],
                [1, 2, 3],
            ]);
        }
    });
    test("mergesort and insertion_sort are stable under reverse", () => {
        const vm = makeVMWithBuiltins();
        const data =
            "let s = import \"core:sort\"\nlet data = [[1, 'a'], [0, 'b'], [1, 'c'], [0, 'd']]\n";
        for (const name of ["mergesort", "insertion_sort"]) {
            expect(
                evalIn(vm, data + `s.${name}(data, key: fn(p) p.0 end)`),
            ).toEqual([
                [0, "b"],
                [0, "d"],
                [1, "a"],
                [1, "c"],
            ]);
            expect(
                evalIn(
                    vm,
                    data + `s.${name}(data, key: fn(p) p.0 end, reverse: yes)`,
                ),
            ).toEqual([
                [1, "a"],
                [1, "c"],
                [0, "b"],
                [0, "d"],
            ]);
        }
    });
});

test("dir", () => {
    const vm = makeVMWithBuiltins();
    expect(evalIn(vm, "[dir([x: 1, y: 2]), dir([10, 20])]")).toEqual([
        ["x", "y"],
        ["0", "1", "length"],
    ]);
});
test("globals and locals", () => {
    const vm = makeVMWithBuiltins();
    expect(
        evalIn(
            vm,
            [
                "globals().injected = 5",
                "let f = fn() locals().y = 7; [y, locals() == globals()] end",
                "[injected, f(), dir().includes('injected')]",
            ].join("\n"),
        ),
    ).toEqual([5, [7, false], true]);
});

describe("core:sys", () => {
    test("audit", () => {
        const vm = makeVMWithBuiltins();
        const log: string[] = [];
        const o = { x: 42 };
        expect(
            evalIn(
                vm,
                [
                    'let sys = import("core:sys")',
                    "sys.add_audit_hook(fn(e, a) log.push e)",
                    "o.x",
                ].join("\n"),
                { o, log },
            ),
        ).toBe(o.x);
        expect(log).toEqual(["object_get_prop"]);
    });
    test("add_audit_hook", () => {
        const vm = makeVMWithBuiltins();
        const events: string[] = [];
        vm.on("add_audit_hook", () => events.push("host"));
        evalIn(vm, 'import("core:sys").add_audit_hook(fn(e, a) 0)');
        expect(events).toEqual(["host"]);
    });
    test("platform information", () => {
        const vm = makeVMWithBuiltins();
        const sys = vm.getModule(new URL("core:sys"))!;
        expect(sys.get("platform")).toBe(vm.platform);
        expect(vm.platform.os).toBe(
            process.platform === "darwin"
                ? "macos"
                : process.platform === "win32"
                  ? "windows"
                  : (process.platform as any),
        );
        expect(evalIn(vm, 'import("core:sys").platform.os')).toBe(
            vm.platform.os,
        );
        const order = sys.get("byteorder");
        expect(["little", "big"]).toContain(order);
        expect(order).toBe(
            new Uint8Array(new Uint16Array([0x0102]).buffer)[0] === 0x02
                ? "little"
                : "big",
        );
        const implementation = sys.get("implementation");
        expect(implementation.name).toBe("backolon");
        expect(typeof implementation.version).toBe("string");
        expect(evalIn(vm, 'import("core:sys").implementation.name')).toBe(
            "backolon",
        );
    });
    test("features is the Lisp-style trait set, live on the VM", () => {
        const vm = makeVMWithBuiltins();
        const sys = vm.getModule(new URL("core:sys"))!;
        // sys.features is vm.features itself, not a copy
        expect(sys.get("features")).toBe(vm.features);
        expect(vm.features).toBeInstanceOf(Set);
        expect(vm.features.has("backolon")).toBeTrue();
        expect(vm.features.has(vm.platform.os)).toBeTrue();
        expect(vm.features.has(vm.platform.host)).toBeTrue();
        expect(vm.features.has(vm.platform.runtime)).toBeTrue();
        expect(vm.features.has("unknown")).toBeFalse();
        // and a script tests membership the same way
        expect(evalIn(vm, '"backolon" in import("core:sys").features')).toBe(
            true,
        );
        expect(evalIn(vm, '"windows" in import("core:sys").features')).toBe(
            vm.platform.os === "windows",
        );
        // host mutation after construction is visible to scripts: Nova
        // adds every loaded plugin's id this way
        vm.features.add("my-plugin");
        expect(evalIn(vm, '"my-plugin" in import("core:sys").features')).toBe(
            true,
        );
        vm.features.delete("backolon");
        expect(evalIn(vm, '"backolon" in import("core:sys").features')).toBe(
            false,
        );
    });
    test("argv is the host's argument array, live on the VM", () => {
        const vm = makeVMWithBuiltins();
        const sys = vm.getModule(new URL("core:sys"))!;
        expect(sys.get("argv")).toBe(vm.argv);
        expect(vm.argv).toEqual([]);
        vm.argv.push("script.bk", "one");
        expect(evalIn(vm, 'import("core:sys").argv')).toEqual([
            "script.bk",
            "one",
        ]);
    });
    test("platform is an object describing the host, live on the VM", () => {
        const vm = makeVMWithBuiltins();
        const sys = vm.getModule(new URL("core:sys"))!;
        expect(sys.get("platform")).toBe(vm.platform);
        expect(typeof vm.platform).toBe("object");
        for (const key of ["host", "runtime", "os", "architecture"])
            expect(typeof vm.platform[key as keyof typeof vm.platform]).toBe(
                "string",
            );
        // under bun test the detection says so
        expect(vm.platform.host).toBe("bun");
        expect(vm.platform.runtime).toBe("jsc");
        expect(typeof vm.platform.version).toBe("string");
        expect(evalIn(vm, 'import("core:sys").platform.host')).toBe("bun");
        expect(evalIn(vm, 'import("core:sys").platform.runtime')).toBe("jsc");
        // a host describing itself differently patches the fields and the
        // trait set; scripts see both
        vm.platform.os = "console" as any;
        vm.platform.architecture = "wasm" as any;
        vm.features.add("console");
        vm.features.add("wasm");
        expect(evalIn(vm, 'import("core:sys").platform.os')).toBe("console");
        expect(evalIn(vm, '"wasm" in import("core:sys").features')).toBe(true);
        // patching one VM does not leak into another
        const other = makeVMWithBuiltins();
        expect(other.platform.os).not.toBe("console");
        expect(other.features.has("console")).toBeFalse();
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
        const vm = makeVMWithBuiltins();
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
        expect(mod.get("before")).toBe(42);
        expect(mod.get("answer")).toBe(3);
    });

    test("without the use(), the same statement is not the new syntax", async () => {
        const vm = makeVMWithBuiltins();
        withAvgModule(vm);
        // under the base grammar the >< has no meaning: `let answer = 2`
        // runs, then the unparseable rest is a syntax error rather than
        // being silently dropped
        const task = vm.startThread(
            new URL("test:///nouse.bk"),
            "let answer = 2 >< 4",
        );
        let error: any;
        task.on("error", (e: any) => (error = e));
        await vm.waitForAll();
        expect(error?.message).toBe("backolon.syntax.unparsed");
    });
});

describe("LazyBuiltinModule", () => {
    test("body runs on first import, once", () => {
        const vm = makeVMWithBuiltins();
        let calls = 0;
        const source = () =>
            'let answer = native + 1\nlet double = fn(x)\n    "Doubles x."\n    x * 2\nend\nexport [`answer:, `double:]';
        const mod = moduleHelper(vm, "core:lazy", { native: 41 }, {}, [
            () => {
                calls++;
                return parseSource(source());
            },
            source,
        ]);
        expect(mod).toBeInstanceOf(LazyBuiltinModule);
        expect(mod.loaded).toBeFalse();
        expect(calls).toBe(0);
        expect(mod.bindings.has("answer")).toBeFalse();
        // split TS+Backolon: the body sees the native binding
        expect(evalIn(vm, 'import("core:lazy").answer')).toBe(42);
        expect(mod.loaded).toBeTrue();
        expect(calls).toBe(1);
        expect(evalIn(vm, 'import("core:lazy")')).toBe(mod);
        expect(evalIn(vm, 'import("core:lazy").double(21)')).toBe(42);
        expect(calls).toBe(1);
        // body bindings are constants, like the native ones, and carry docs
        expect(mod.constants.has("answer")).toBeTrue();
        expect(mod.get("double").__doc__).toContain("Doubles x.");
    });

    test("pure Backolon module: empty natives", () => {
        const vm = makeVMWithBuiltins();
        const source = () => "let greeting = 'hello'\nexport greeting";
        const mod = moduleHelper(vm, "core:pure", {}, {}, [
            () => parseSource(source()),
            source,
        ]);
        expect(mod.loaded).toBeFalse();
        expect(evalIn(vm, 'import("core:pure").greeting')).toBe("hello");
        expect(mod.loaded).toBeTrue();
    });

    test("no body thunk: loaded from the start", () => {
        const vm = makeVMWithBuiltins();
        const mod = moduleHelper(vm, "core:native-only", { x: 1 });
        expect(mod.loaded).toBeTrue();
        expect(evalIn(vm, 'import("core:native-only").x')).toBe(1);
    });

    test("body importing itself is a circular import", () => {
        const vm = makeVMWithBuiltins();
        const source = () => 'let me = import("core:selfish")';
        const mod = moduleHelper(vm, "core:selfish", {}, {}, [
            () => parseSource(source()),
            source,
        ]);
        expect(() => evalIn(vm, 'import("core:selfish")')).toThrow();
        expect(mod.loaded).toBeFalse();
    });

    test("error in body propagates and a later import retries", () => {
        const vm = makeVMWithBuiltins();
        let calls = 0;
        const source = () =>
            calls === 1
                ? "let x = 1\nthrow ValueError::()"
                : "let x = 2\nexport x";
        const mod = moduleHelper(vm, "core:flaky", {}, {}, [
            () => {
                calls++;
                return parseSource(source());
            },
            source,
        ]);
        expect(() => evalIn(vm, 'import "core:flaky"')).toThrow();
        expect(mod.loaded).toBeFalse();
        expect(evalIn(vm, 'import("core:flaky").x')).toBe(2);
        expect(mod.loaded).toBeTrue();
        expect(calls).toBe(2);
    });

    test("builtins body already ran; sys imports as the same object", () => {
        const vm = makeVMWithBuiltins();
        expect(vm.builtins.loaded).toBeTrue();
        expect(evalIn(vm, "[...range(3)]")).toEqual([0, 1, 2]);
        const sys = vm.getModule(new URL("core:sys"))!;
        expect(evalIn(vm, 'import("core:sys")')).toBe(sys);
        expect(evalIn(vm, 'import("core:sys")')).toBe(sys);
    });
});

describe("misc builtins", () => {
    test("bytes", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `let b = bytes::("hi")
[b.0, b.1, #b, repr(b), b == bytes::([104, 105]), 104 in b,
 #bytes::(3), bytes::([65]).__str__(), bytes.__doc__ == b.__doc__]`,
            ),
        ).toEqual([
            104,
            105,
            2,
            "bytes([0x68, 0x69])",
            true,
            true,
            3,
            "A",
            true,
        ]);
    });

    test("callable, hasattr, eval", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `[callable(print), callable(fn() 1 end), callable(5),
 hasattr([a: 1], "a"), hasattr([a: 1], "b"), eval("1 + 2"),
 eval("let q = 5; q * 2")]`,
            ),
        ).toEqual([true, true, false, true, false, 3, 10]);
    });

    test("help", async () => {
        const vm = makeVMWithBuiltins();
        const listing = evalIn(vm, "help()");
        expect(listing).toContain("print");
        expect(evalIn(vm, "help(print)")).toContain("print");
        // Class syntax comes from core:oop, so this goes through evalText
        // (statement at a time) rather than evalIn.
        const url = new URL("test:///help-class.bk");
        const mod = vm.createAndCacheModule(url, null);
        expect(
            await vm.evalText(
                mod,
                url,
                `use import "core:oop";
let P = class
    "A point."
    let m = fn() 2 end
end
help P`,
            ),
        ).toContain("A point.");
    });

    test("math and random modules import", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `let math = import "core:math"
[math.floor(1.7), math.pi > 3.14, math.sqrt(16)]`,
            ),
        ).toEqual([1, true, 4]);
        const seeded = evalIn(
            vm,
            `let random = import "core:random"
random.seed 42
[random.random(), random.random()]`,
        );
        const again = evalIn(
            makeVMWithBuiltins(),
            `let random = import "core:random"
random.seed 42
[random.random(), random.random()]`,
        );
        expect(seeded).toEqual(again);
        for (const value of seeded) {
            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThan(1);
        }
    });
});

import { describe, expect, test } from "bun:test";
import { Ellipsis, type Context, type TaskGen } from "../src";
import { evalIn, testTest, TestVM } from "./utils";

describe("generators", () => {
    testTest(test, "range defined in Backolon, driven by for", (vm) => {
        expect(
            evalIn(
                vm,
                [
                    "let range = gen(fn(n) do",
                    "    let i = 0",
                    "    while i < n do",
                    "        yield i",
                    "        i = i + 1",
                    "    end",
                    "end)",
                    "let out = []",
                    "for x = range(4) do out = out + [x] end",
                    "out",
                ].join("\n"),
            ),
        ).toEqual([0, 1, 2, 3]);
    });

    testTest(
        test,
        "calling a generator function does not run the body",
        (vm) => {
            expect(
                evalIn(
                    vm,
                    [
                        "let out = []",
                        "let g = gen(fn() do out = out + [1]; yield 2 end)()",
                        "out",
                    ].join("\n"),
                ),
            ).toEqual([]);
        },
    );

    testTest(
        test,
        "__next__ directly, exhaustion is Ellipsis and stays Ellipsis",
        (vm) => {
            const result = evalIn(
                vm,
                [
                    "let g = gen(fn() do yield 1; yield 2 end)()",
                    "[g.__next__(), g.__next__(), g.__next__(), g.__next__()]",
                ].join("\n"),
            );
            expect(result).toEqual([1, 2, Ellipsis, Ellipsis]);
        },
    );

    testTest(test, "send value becomes the yield form's value", (vm) => {
        expect(
            evalIn(
                vm,
                [
                    "let g = gen(fn() do",
                    "    let x = yield 1",
                    "    yield x + 1",
                    "end)()",
                    "[g.__next__(), g.__next__(41)]",
                ].join("\n"),
            ),
        ).toEqual([1, 42]);
    });

    testTest(test, "yield() yields null", (vm) => {
        expect(
            evalIn(
                vm,
                "let g = gen(fn() do yield(); yield 2 end)()\n" +
                    "[g.__next__(), g.__next__()]",
            ),
        ).toEqual([null, 2]);
    });

    testTest(test, "body return value is discarded", (vm) => {
        const result = evalIn(
            vm,
            "let g = gen(fn() do yield 1; return(99) end)()\n" +
                "[g.__next__(), g.__next__()]",
        );
        expect(result).toEqual([1, Ellipsis]);
    });

    testTest(
        test,
        "generator function is itself iterable with no arguments",
        (vm) => {
            expect(
                evalIn(
                    vm,
                    [
                        "let out = []",
                        "for x = gen(fn() do yield 7; yield 8 end) do",
                        "    out = out + [x]",
                        "end",
                        "out",
                    ].join("\n"),
                ),
            ).toEqual([7, 8]);
        },
    );

    testTest(test, "yield outside a generator is an error", (vm) => {
        expect(() => vm.evalStr("yield 1", undefined, true)).toThrow(
            "backolon.eval.yield_outside_generator",
        );
        expect(() =>
            vm.evalStr("let f = fn() yield 1\nf()", undefined, true),
        ).toThrow("backolon.eval.yield_outside_generator");
    });

    testTest(test, "gen of a non-function is an error", (vm) => {
        expect(() => evalIn(vm, "gen(5)")).toThrow(
            "backolon.generator.not_a_function",
        );
    });

    testTest(
        test,
        "error inside a generator propagates, then it is exhausted",
        (vm) => {
            expect(
                evalIn(
                    vm,
                    [
                        "let g = gen(fn() do yield 1; nosuchvar end)()",
                        "let first = g.__next__()",
                        "let caught = try",
                        "    g.__next__()",
                        "catch NameError",
                        "    42",
                        "end",
                        "[first, caught, g.__next__()]",
                    ].join("\n"),
                ),
            ).toEqual([1, 42, Ellipsis]);
        },
    );

    test("async inside the body interleaves with yields", async () => {
        class AsyncInputVM extends TestVM {
            override *inputhook(
                _ctx: Context,
                prompt?: unknown,
            ): TaskGen<string> {
                // park on a real promise, like a host reading a line
                return yield Promise.resolve(`answer to ${prompt}`);
            }
        }
        const vm = new AsyncInputVM(false);
        const mod = vm.createAndCacheModule(new URL("repl:main"), null);
        const result = await vm.evalText(
            mod,
            new URL("repl:cell-1"),
            [
                "let g = gen(fn() do",
                '    yield input("one")',
                '    yield input("two")',
                "end)()",
                "[g.__next__(), g.__next__(), g.__next__()]",
            ].join("\n"),
        );
        expect(result).toEqual(["answer to one", "answer to two", Ellipsis]);
    });

    testTest(
        test,
        "a generator can delegate to another with for + yield",
        (vm) => {
            expect(
                evalIn(
                    vm,
                    [
                        "let inner = gen(fn() do yield 1; yield 2 end)",
                        "let outer = gen(fn()",
                        "    for x = inner() do",
                        "        yield x * 10",
                        "    end",
                        "    yield 99",
                        "end)",
                        "let out = []",
                        "for y = outer() do out = out + [y] end",
                        "out",
                    ].join("\n"),
                ),
            ).toEqual([10, 20, 99]);
        },
    );

    testTest(
        test,
        "for still iterates lists, strings, Sets, and Maps",
        (vm) => {
            const collect = (iterable: string) =>
                evalIn(
                    vm,
                    `let out = []\nfor x = ${iterable} do out = out + [x] end\nout`,
                );
            expect(collect("[10, 20]")).toEqual([10, 20]);
            expect(collect('"ab"')).toEqual(["a", "b"]);
            expect(collect("%[1, 2]")).toEqual([1, 2]);
            expect(collect("%[a: 1]")).toEqual([["a", 1]]);
        },
    );

    testTest(test, "for over a non-iterable is still an error", (vm) => {
        expect(() => evalIn(vm, "for x = 5 do x end")).toThrow(
            "backolon.eval.not_iterable",
        );
    });

    testTest(test, "generators splat into collections and calls", (vm) => {
        const pre =
            "let range = gen(fn(n) do let i = 0; " +
            "while i < n do yield i; i = i + 1 end end)\n";
        expect(evalIn(vm, pre + "[...range(3)]")).toEqual([0, 1, 2]);
        expect(
            evalIn(
                vm,
                pre + "let f = fn(a, b, c) a + b + c end\nf(...range(3))",
            ),
        ).toBe(3);
    });

    testTest(test, "filter/map/reduce pipes over a generator", (vm) => {
        const pre =
            "let range = gen(fn(n) do let i = 0; " +
            "while i < n do yield i; i = i + 1 end end)\n";
        const collect = (expr: string) =>
            evalIn(
                vm,
                pre +
                    `let out = []\nfor x = ${expr} do out = out + [x] end\nout`,
            );
        expect(collect("range(5) |?> it % 2 == 0")).toEqual([0, 2, 4]);
        expect(collect("range(3) |*> it * 10")).toEqual([0, 10, 20]);
        expect(evalIn(vm, pre + "range(4) |+>[0] _ + it")).toBe(6);
    });

    testTest(test, "yield from delegates to an iterable", (vm) => {
        expect(
            evalIn(vm, "let g = gen fn() yield from [1, 2, 3] end\n[...g()]"),
        ).toEqual([1, 2, 3]);
        // from another generator
        expect(
            evalIn(
                vm,
                "let inner = gen fn() yield 1; yield 2 end\n" +
                    "let g = gen fn() yield from inner() end\n[...g()]",
            ),
        ).toEqual([1, 2]);
        // inside a loop, mixed with plain yields
        expect(
            evalIn(
                vm,
                "let g = gen fn()\n" +
                    "    for i = [1, 2]\n" +
                    "        yield from [i, i * 10]\n" +
                    "    end\n" +
                    "    yield 99\n" +
                    "end\n[...g()]",
            ),
        ).toEqual([1, 10, 2, 20, 99]);
        // sent values forward into the delegate
        expect(
            evalIn(
                vm,
                "let inner = gen fn() yield(yield 1) end\n" +
                    "let g = gen fn() yield from inner() end\n" +
                    "let it = g()\n[it.__next__(), it.__next__(42)]",
            ),
        ).toEqual([1, 42]);
    });

    testTest(test, "pipes match the input collection type", (vm) => {
        expect(evalIn(vm, "[1, 2, 3] |*> it * 2")).toEqual([2, 4, 6]);
        expect(evalIn(vm, "%[1, 2] |*> it * 2")).toEqual(new Set([2, 4]));
        expect(evalIn(vm, '"ab" |?> it != "a"')).toBe("b");
    });
});

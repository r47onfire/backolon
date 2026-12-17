import { expect, test } from "bun:test";
import { Ellipsis } from "../src";
import { evalIn, makeVMWithBuiltins as makeVM } from "./utils";

test("tail recursion does not blow the stack", () => {
    const vm = makeVM();
    expect(
        evalIn(
            vm,
            "let count = fn(n, acc) if n <= 0 then acc else count(n - 1, acc + 1) end end; count(10000, 0)",
        ),
    ).toBe(10000);
}, 18000);

test("mutual tail recursion", () => {
    const vm = makeVM();
    expect(
        evalIn(
            vm,
            [
                "let even = fn(n) if n <= 0 then true else odd(n - 1) end end",
                "let odd = fn(n) if n <= 0 then false else even(n - 1) end end",
                "even(10001)",
            ].join("\n"),
        ),
    ).toBeFalse();
}, 30000);

test("return in a tail-called function returns from both", () => {
    const vm = makeVM();
    expect(
        evalIn(vm, "let f = fn() return(42) end; let g = fn() f() end; g()"),
    ).toBe(42);
    // and at the bottom of a tail-recursive chain
    expect(
        evalIn(
            vm,
            "let f = fn(n) if n <= 0 then return(7) else f(n - 1) end end; f(20000)",
        ),
    ).toBe(7);
}, 30000);

test("an outer return reached from a tail-called inner function", () => {
    const vm = makeVM();
    expect(
        evalIn(
            vm,
            [
                "let f = fn() do",
                "    let r = return",
                "    let g = fn() r(7) end",
                "    g()",
                "    99",
                "end",
                "f()",
            ].join("\n"),
        ),
    ).toBe(7);
});

test("return in non-tail position is still local", () => {
    const vm = makeVM();
    expect(evalIn(vm, "let f = fn() do return(1); 2 end end; f() + 10")).toBe(
        11,
    );
    expect(
        evalIn(
            vm,
            "let outer = fn() do let inner = fn() return(5) end; inner() + 1 end end; outer()",
        ),
    ).toBe(6);
});

test("try/catch around a tail-recursive call", () => {
    const vm = makeVM();
    expect(
        evalIn(
            vm,
            [
                "let f = fn(n) if n <= 0 then throw ValueError::() else f(n - 1) end end",
                "try f(20000) catch e = ValueError do 42 end finally print(9) end",
            ].join("\n"),
        ),
    ).toBe(42);
    expect(vm.out).toEqual(["9"]);
}, 30000);

test("try inside a tail-recursive function still catches", () => {
    const vm = makeVM();
    expect(
        evalIn(
            vm,
            [
                "let f = fn(n) do",
                "    try",
                "        if n <= 0 then missing_name else f(n - 1) end",
                "    catch e = NameError do 42 end",
                "end end",
                "f(10)",
            ].join("\n"),
        ),
    ).toBe(42);
});

test("a generator containing tail recursion", () => {
    const vm = makeVM();
    expect(
        evalIn(
            vm,
            [
                "let count = fn(n, acc) if n <= 0 then acc else count(n - 1, acc + 1) end end",
                "let g = (gen fn() do yield count(20000, 0); yield(2); return(99) end)()",
                "[g.__next__(), g.__next__(), g.__next__()]",
            ].join("\n"),
        ),
    ).toEqual([20000, 2, Ellipsis]);
}, 30000);

test("macro result through a tail call expands at the caller", () => {
    const vm = makeVM();
    expect(
        evalIn(
            vm,
            "let x = 7; let f = fn() return macro(`x) end; let g = fn() f() end; g()",
        ),
    ).toBe(7);
});

test("tail call through pipe and logical operators", () => {
    const vm = makeVM();
    expect(
        evalIn(
            vm,
            "let count = fn(n) if n <= 0 then 0 else (n - 1) |> count(it) end end; count(20000)",
        ),
    ).toBe(0);
    expect(
        evalIn(vm, "let count = fn(n) n > 0 && count(n - 1) end; count(20000)"),
    ).toBeFalse();
}, 30000);

test("stored return called after the function returned is a runtime error", () => {
    const vm = makeVM();
    expect(() =>
        evalIn(
            vm,
            ["let ret", "let f = fn() ret = return", "f()", "ret()"].join(
                "\n",
            ),
        ),
    ).toThrow("backolon.eval.stale_control");
    // catchable at the call site, with a traceback
    expect(
        evalIn(
            vm,
            [
                "let ret2",
                "let g = fn() ret2 = return",
                "g()",
                "try ret2() catch e = RuntimeError do e.message end end",
            ].join("\n"),
        ),
    ).toBe("backolon.eval.stale_control");
    // a handler may resume it, making the stale call return the value
    expect(
        evalIn(
            vm,
            [
                "let ret3",
                "let h = fn() ret3 = return",
                "h()",
                "try ret3() catch RuntimeError do resume(5) end end",
            ].join("\n"),
        ),
    ).toBe(5);
});

test("stored break/continue/resume called after their extent ended", () => {
    const vm = makeVM();
    expect(() =>
        evalIn(
            vm,
            "let b\nwhile true do b = fn(v) break(v) end; break() end\nb(1)",
        ),
    ).toThrow("backolon.eval.stale_control");
    expect(() =>
        evalIn(vm, "let c\nfor x = [1] do c = continue end\nc()"),
    ).toThrow("backolon.eval.stale_control");
    expect(() =>
        evalIn(
            vm,
            [
                "let r",
                "try throw(ValueError::()) catch e = ValueError do r = resume; 1 end end",
                "r(2)",
            ].join("\n"),
        ),
    ).toThrow("backolon.eval.stale_control");
    // break from a nested call while the loop is alive still works
    expect(
        evalIn(
            vm,
            "let b2\nlet f = fn() b2(9) end\nwhile true do b2 = fn(v) break(v) end; f() end",
        ),
    ).toBe(9);
});

test("stored return called while its generator is parked", () => {
    const vm = makeVM();
    // through the real task driver, which converts the escaped signal
    expect(() =>
        vm.evalStr(
            [
                "let ret",
                "let g = gen(fn() do ret = return; yield 1; 2 end)()",
                "g.__next__()",
                "ret()",
            ].join("\n"),
            undefined,
            true,
        ),
    ).toThrow("backolon.eval.stale_control");
});

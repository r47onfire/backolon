import { describe, expect, test } from "bun:test";
import { LazyBuiltinModule } from "../src";
import { evalIn, makeVMWithBuiltins } from "./utils";

const s = Symbol.for;

const types = (vm: ReturnType<typeof makeVMWithBuiltins>): LazyBuiltinModule =>
    evalIn(vm, 'import "core:types"');

let moduleCount = 0;
/** Evaluate with core:oop used, so the class syntax exists (see class test). */
const evalOop = async (
    vm: ReturnType<typeof makeVMWithBuiltins>,
    src: string,
) => {
    const url = new URL(`test:///types-oop${moduleCount++}.bk`);
    const mod = vm.createAndCacheModule(url, null);
    return vm.evalText(mod, url, 'use import "core:oop";\n' + src);
};

describe("core:types", () => {
    test("typeof groups the values", async () => {
        const vm = makeVMWithBuiltins();
        const t = types(vm);
        expect(t.id.href).toBe("core:types");
        const kind = (src: string) =>
            evalIn(vm, `let t = import "core:types"; t.typeof(${src})`);
        expect(kind("()")).toBe(s("null"));
        expect(kind("void")).toBe(s("undefined"));
        expect(kind("true")).toBe(s("bool"));
        expect(kind("1.5")).toBe(s("number"));
        expect(kind("10 ** 30")).toBe(s("bigint"));
        expect(kind('"x"')).toBe(s("string"));
        expect(kind(":x")).toBe(s("symbol"));
        expect(kind("[1]")).toBe(s("list"));
        expect(kind("[:]")).toBe(s("object"));
        expect(kind("%[:]")).toBe(s("map"));
        expect(kind("%[]")).toBe(s("set"));
        expect(kind('bytes::("hi")')).toBe(s("bytes"));
        expect(kind("fn(x) x end")).toBe(s("function"));
        expect(kind("bool")).toBe(s("function"));
        expect(kind('import "core:types"')).toBe(s("module"));
        expect(
            await evalOop(
                vm,
                'let t = import "core:types"; ' +
                    "let P = class end; [t.typeof(P), t.typeof(P::())]",
            ),
        ).toEqual([s("class"), s("object")]);
    });

    test("predicates match typeof, plus is_integer and is_iterable", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `let t = import "core:types"
                 [t.is_null(()), t.is_undefined(void), t.is_bool(false),
                  t.is_number(1), t.is_number(10 ** 30), t.is_bigint(10 ** 30),
                  t.is_integer(2.0), t.is_integer(2.5), t.is_integer(10 ** 30),
                  t.is_string("x"), t.is_symbol(:x), t.is_list([]),
                  t.is_map(%[:]), t.is_map([:]), t.is_set(%[]),
                  t.is_bytes(bytes::("x")), t.is_function(bool),
                  t.is_object([:]), t.is_object([]), t.is_module(t),
                  t.is_iterable("ab"), t.is_iterable(%[:]),
                  t.is_iterable(0), t.is_iterable(())]`,
            ),
        ).toEqual([
            true,
            true,
            true,
            true,
            false,
            true,
            true,
            false,
            true,
            true,
            true,
            true,
            true,
            false,
            true,
            true,
            true,
            true,
            false,
            true,
            true,
            true,
            false,
            false,
        ]);
        expect(
            await evalOop(
                vm,
                'let t = import "core:types"; ' +
                    "let P = class end; [t.is_class(P), t.is_function(P)]",
            ),
        ).toEqual([true, false]);
    });

    test("numeric conversions are strict and exact", () => {
        const vm = makeVMWithBuiltins();
        const run = (src: string) =>
            evalIn(vm, `let t = import "core:types"; ${src}`);
        expect(run('t.to_number(" 1.5e2 ")')).toBe(150);
        expect(run('t.to_number("0x10")')).toBe(16);
        expect(run('t.to_number("-0b101")')).toBe(-5);
        expect(run("t.to_number(true)")).toBe(1);
        expect(run("t.to_number(10 ** 30)")).toBe(1e30);
        expect(run('t.to_int("-12.9")')).toBe(-12);
        expect(run("t.to_int(12.9)")).toBe(12);
        expect(run('t.to_int("123456789012345678901234567890")')).toBe(
            123456789012345678901234567890n,
        );
        expect(run("t.to_bigint(42)")).toBe(42n);
        expect(run('t.to_bigint("0x10")')).toBe(16n);
        for (const src of [
            't.to_number("12x")',
            't.to_number("")',
            't.to_int("x")',
        ])
            expect(() => run(src)).toThrow("backolon.types.bad_number");
        for (const src of [
            "t.to_number([])",
            "t.to_number(())",
            "t.to_number(:x)",
            "t.to_int(1 / 0)",
            "t.to_bigint(1.5)",
        ])
            expect(() => run(src)).toThrow("backolon.types.cannot_convert");
    });

    test("bool, string, and symbol conversions reuse the protocols", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `let t = import "core:types"
                 [t.to_bool([]), t.to_bool([0]), t.to_string(42),
                  t.to_string([1, 2]), t.to_symbol("foo"), t.to_symbol(:foo)]`,
            ),
        ).toEqual([false, true, "42", "1,2", s("foo"), s("foo")]);
        expect(() =>
            evalIn(vm, 'let t = import "core:types"; t.to_symbol(42)'),
        ).toThrow("backolon.types.cannot_convert");
    });

    test("collection conversions copy and materialize", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `let t = import "core:types"
                 let xs = [1, 2]
                 let ys = t.to_list(xs)
                 ys.push(3)
                 [xs, ys, t.to_list("ab"), t.to_list(%[1, 2, 2]),
                  t.to_list(bytes::("hi")), t.to_set([1, 2, 2]),
                  t.to_map([:a: 1]), t.to_map([[":a", 1]])]`,
            ),
        ).toEqual([
            [1, 2],
            [1, 2, 3],
            ["a", "b"],
            [1, 2],
            [104, 105],
            new Set([1, 2]),
            new Map([[s("a"), 1]]),
            new Map([[":a", 1]]),
        ]);
        // a map round-trips through its pairs
        expect(
            evalIn(
                vm,
                'let t = import "core:types"; t.to_map(t.to_list(%[:a: 1]))',
            ),
        ).toEqual(new Map([[s("a"), 1]]));
        for (const src of [
            "t.to_list(0)",
            "t.to_set(())",
            "t.to_map(0)",
            't.to_map("ab")',
            "t.to_map([[1]])",
        ])
            expect(() =>
                evalIn(vm, `let t = import "core:types"; ${src}`),
            ).toThrow();
    });

    test("is_iterable is accurate for class instances", async () => {
        const vm = makeVMWithBuiltins();
        // No per-class __iter__: an instance inherits Object.prototype's
        // default, bound on access. That default only adapts host
        // iterables, so a plain instance is not iterable.
        expect(
            await evalOop(
                vm,
                `let t = import "core:types"
                 let P = class
                     let __init__ = fn(@x) end
                 end
                 let Q = class
                     let __iter__ = fn() [1, 2].__iter__() end
                 end
                 [t.is_iterable(P::(1)), t.is_iterable(Q::()),
                  t.to_list(Q::()), t.to_map(P::(3))]`,
            ),
        ).toEqual([false, true, [1, 2], new Map([["x", 3]])]);
    });

    test("resuming a not-iterable error supplies a replacement", () => {
        const vm = makeVMWithBuiltins();
        // A list, a string, an iterator, and sorted's input all resume
        // with an iterable; none of these may hang.
        expect(
            evalIn(
                vm,
                `let t = import "core:types"
                 [try t.to_list(0) catch e = TypeError do resume([1, 2]) end end,
                  try t.to_set(0) catch e = TypeError do resume([1, 2, 2]) end end,
                  try sorted(0) catch e = TypeError do resume([2, 1]) end end,
                  try t.to_list(0) catch e = TypeError do resume("ab") end end,
                  try t.to_list(0) catch e = TypeError do resume([3].__iter__()) end end]`,
            ),
        ).toEqual([[1, 2], new Set([1, 2]), [1, 2], ["a", "b"], [3]]);
    });

    test("members are exported and documented", () => {
        const vm = makeVMWithBuiltins();
        const t = types(vm);
        for (const name of [
            "typeof",
            "is_number",
            "is_class",
            "is_iterable",
            "to_number",
            "to_int",
            "to_list",
            "to_map",
        ]) {
            expect(t.isExported(name)).toBeTrue();
            expect(t.get(name).__doc__).toContain(`.func ${name}(`);
        }
    });
});

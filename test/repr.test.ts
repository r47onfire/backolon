import { describe, expect, test } from "bun:test";
import { Builtin, NO_ARGS_SIG } from "../src";
import { reprValue } from "../website/repl/kernel";
import { evalIn, makeVMWithBuiltins } from "./utils";

test("primitives", () => {
    const vm = makeVMWithBuiltins();
    expect(evalIn(vm, "repr(5)")).toBe("5");
    expect(evalIn(vm, "repr(-0)")).toBe("-0");
    expect(evalIn(vm, "repr(1 / 0)")).toBe("Infinity");
    expect(evalIn(vm, "repr(0 / 0)")).toBe("NaN");
    expect(evalIn(vm, "repr(10 ** 30)")).toBe(
        "1000000000000000000000000000000",
    );
    expect(evalIn(vm, "repr(true)")).toBe("true");
    expect(evalIn(vm, "repr(())")).toBe("()");
    expect(evalIn(vm, "repr(void)")).toBe("void");
    expect(evalIn(vm, "repr(Ellipsis)")).toBe("Ellipsis");
    expect(evalIn(vm, "repr(NotImplemented)")).toBe("NotImplemented");
});

test("strings are quoted and escaped", () => {
    const vm = makeVMWithBuiltins();
    expect(evalIn(vm, 'repr("hi")')).toBe('"hi"');
    expect(evalIn(vm, String.raw`repr("a\"b\n")`)).toBe(String.raw`"a\"b\n"`);
    // nested strings are quoted too, unlike print
    expect(evalIn(vm, 'repr(["a"])')).toBe('["a"]');
});

test("containers", () => {
    const vm = makeVMWithBuiltins();
    expect(evalIn(vm, "repr([])")).toBe("[]");
    expect(evalIn(vm, 'repr([1, "a", [2]])')).toBe('[1, "a", [2]]');
    expect(evalIn(vm, "repr([:])")).toBe("[:]");
    expect(evalIn(vm, 'repr([a: 1, b: "x"])')).toBe('[a: 1, b: "x"]');
    expect(evalIn(vm, "repr(%[:])")).toBe("%[:]");
    expect(evalIn(vm, "repr(%[a: 1])")).toBe('%["a": 1]');
    expect(evalIn(vm, "repr(%[])")).toBe("%[]");
    expect(evalIn(vm, "repr(%[1, 2])")).toBe("%[1, 2]");
});

test("builtin containers and objects have __repr__ methods", () => {
    const vm = makeVMWithBuiltins();
    expect(evalIn(vm, "[1, [2]].__repr__()")).toBe("[1, [2]]");
    expect(evalIn(vm, "[a: 1].__repr__()")).toBe("[a: 1]");
    expect(evalIn(vm, "[:].__repr__()")).toBe("[:]");
    expect(evalIn(vm, "(%[a: 1]).__repr__()")).toBe('%["a": 1]');
    expect(evalIn(vm, "(%[1]).__repr__()")).toBe("%[1]");
});

test("self-referential list and map get datum labels", () => {
    const vm = makeVMWithBuiltins();
    expect(evalIn(vm, "let a = []; a.push a; repr(a)")).toBe("#0=[#0#]");
    expect(evalIn(vm, "let m = %[:]; m.set(m, 1); repr(m)")).toBe(
        "#0=%[#0#: 1]",
    );
    // a direct __repr__ call establishes the context too
    expect(evalIn(vm, "let a = []; a..push(a); a.__repr__()")).toBe("#0=[#0#]");
});

test("shared values are defined at first occurrence", () => {
    const vm = makeVMWithBuiltins();
    expect(evalIn(vm, "let x = [1]; repr([x, x])")).toBe("[#1=[1], #1#]");
    expect(evalIn(vm, "let x = [1]; repr([x, x, x])")).toBe(
        "[#1=[1], #1#, #1#]",
    );
    // primitives are not tracked, so repeats stay plain
    expect(evalIn(vm, 'repr([1, 1, "a", "a"])')).toBe('[1, 1, "a", "a"]');
    // a shared cyclic value still gets exactly one definition
    expect(evalIn(vm, "let a = []; a..push(a); repr([a, a])")).toBe(
        "[#1=[#1#], #1#]",
    );
});

test("custom __repr__ and __str__ fallback", () => {
    const vm = makeVMWithBuiltins();
    expect(evalIn(vm, 'let o = [__repr__: fn() "custom" end]; repr(o)')).toBe(
        "custom",
    );
    expect(evalIn(vm, 'let o = [__str__: fn() "strform" end]; repr(o)')).toBe(
        "strform",
    );

    class Widget {
        __repr__ = new Builtin(function* () {
            return "<Widget>";
        }, NO_ARGS_SIG);
    }
    class Gadget {
        __str__ = new Builtin(function* () {
            return "gadget!";
        }, NO_ARGS_SIG);
    }
    expect(evalIn(vm, "repr(w)", { w: new Widget() })).toBe("<Widget>");
    expect(evalIn(vm, "repr(g)", { g: new Gadget() })).toBe("gadget!");
});

test("nested repr inside a custom __repr__ shares the context", () => {
    const vm = makeVMWithBuiltins();
    expect(
        evalIn(
            vm,
            'let o = [__repr__: fn() "W(" + repr([1, 2]) + ")" end]; repr([o, o])',
        ),
    ).toBe("[#1=W([1, 2]), #1#]");
});

test("__repr__ is called exactly once per occurrence", () => {
    const vm = makeVMWithBuiltins();
    // a side-effecting __repr__ must not be re-run by a second pass
    expect(
        evalIn(
            vm,
            "let n = 0; let o = [__repr__: fn() n += 1; \"call\\(n)\" end]; [repr([o, o]), n]",
        ),
    ).toEqual(["[#1=call1, #1#]", 1]);
});

test("__context__ gets cleaned up properly", () => {
    const vm = makeVMWithBuiltins();
    expect(evalIn(vm, "repr.__context__")).toBeUndefined();
    expect(() =>
        evalIn(
            vm,
            "let o = [__repr__: fn() throw ValueError::() end]; repr(o)",
        ),
    ).toThrow();
    expect(evalIn(vm, "repr.__context__")).toBeUndefined();
    expect(evalIn(vm, "repr([1])")).toBe("[1]");
});

test("interned symbols are boring, uninterned are tracked", () => {
    const vm = makeVMWithBuiltins();
    const interned = Symbol.for("foo");
    expect(evalIn(vm, "repr(s)", { s: interned })).toBe(":foo");
    // repeats of an interned symbol stay plain
    expect(evalIn(vm, "repr([s, s])", { s: interned })).toBe("[:foo, :foo]");
    // an uninterned symbol is identity-bearing, so it gets labels
    const s = Symbol("foo");
    // a lone occurrence gets no marker; markers are only for
    // values that appear at least twice
    expect(evalIn(vm, "repr(s)", { s })).toBe("::foo");
    expect(evalIn(vm, "repr([s, s])", { s })).toBe("[#1=::foo, #1#]");
    expect(evalIn(vm, "repr([s, s, s])", { s })).toBe("[#1=::foo, #1#, #1#]");
});

test("functions and modules", () => {
    const vm = makeVMWithBuiltins();
    expect(evalIn(vm, "repr(repr)")).toBe("<fn repr>");
    expect(evalIn(vm, 'repr(import("core:builtins"))')).toBe(
        "<module core:builtins>",
    );
});

test("REPL result display goes through repr", async () => {
    const cyclic: any[] = [];
    cyclic.push(cyclic);
    expect(await reprValue(cyclic)).toBe("#0=[#0#]");
    expect(await reprValue({})).toBe("[:]");
    expect(await reprValue("hi")).toBe('"hi"');
});

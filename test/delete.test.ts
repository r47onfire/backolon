import { parseToCST } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { expect, test } from "bun:test";
import { Context, deleteRef, Module, Ref, Task, type TaskGen } from "../src";
import { drive, evalIn, makeBareVM, testTest } from "./utils";

test("__delattr__", () => {
    const vm = makeBareVM();
    expect(
        evalIn(vm, "let o = [a: 1, b: 2]\nlet r = &o.a\nr.__del__()\no.b"),
    ).toBe(2);
    expect(() =>
        evalIn(vm, "let o = [a: 1, b: 2]\nlet r = &o.a\nr.__del__()\no.a"),
    ).toThrow(/backolon\.eval\.no_attribute/);
});
test("__delitem__", () => {
    const vm = makeBareVM();
    expect(
        evalIn(vm, 'let o = [a: 1]\nlet r = &o.("a")\nr.__del__()\no.("a")'),
    ).toBeUndefined();
});
test("Map entry", () => {
    const vm = makeBareVM();
    expect(
        evalIn(vm, 'let m = %[k: 1, j: 2]\nlet r = &m.("k")\nr.__del__()\n#m'),
    ).toBe(1);
});
test("variable binding", () => {
    const vm = makeBareVM();
    expect(evalIn(vm, "let x = 1\nlet r = &x\nr.__del__()\nlet x = 2\nx")).toBe(
        2,
    );
    expect(() => evalIn(vm, "let y = 1\nlet r = &y\nr.__del__()\ny")).toThrow(
        "backolon.variable.nonexistent",
    );
});
test("constant binding (error)", () => {
    const vm = makeBareVM();
    expect(() =>
        evalIn(vm, "let r = &fixed\nr.__del__()", {}, { fixed: 1 }),
    ).toThrow("backolon.variable.readonly");
});
test("env member", () => {
    const vm = makeBareVM();
    const env = new Module([], new URL("test:///env.bk"), null);
    env.add("thing", 42);
    evalIn(vm, "let r = &env.thing\nr.__del__()", { env });
    expect(env.get("thing")[1]).toBe(false);
});
test("None", () => {
    const vm = makeBareVM();
    expect(
        evalIn(vm, "let r = &nothing?.a\nr.__del__()\nnothing?.a", {
            nothing: null,
        }),
    ).toBeNull();
});
test("audit event", () => {
    const vm = makeBareVM();
    const o: Record<string, any> = { a: 1, b: 2 };
    const events: any[] = [];
    vm.on("object_del_prop", (p) => events.push(p));
    evalIn(vm, "let r = &o.a\nr.__del__()", { o });
    expect(events).toEqual([["a", o]]);
    expect(o).toEqual({ b: 2 });
});
test("deleteRef directly", () => {
    const vm = makeBareVM();
    const url = new URL("test:///delref.bk");
    const mod = vm.createAndCacheModule(url, null);
    const o: Record<string, any> = { a: 1, b: 2 };
    mod.add("o", o);
    const task = new Task(vm, "test", 0);
    const form = condenseCST(
        parseToCST(
            "o.a",
            url,
            0,
            "exprs",
            mod.grammar,
            "exprs",
            "BAD",
            mod.memo,
        ),
    );
    drive(deleteRef(new Context(task, mod, null, null), form.children![0]!));
    expect(o).toEqual({ b: 2 });
});
test("errors", () => {
    const vm = makeBareVM();
    const mod = vm.createAndCacheModule(new URL("test:///plain.bk"), null);
    const task = new Task(vm, "test", 0);
    class PlainRef extends Ref {
        hasThis = false;
        this_ = undefined;
        *get(): TaskGen<any> {
            return 1;
        }
        *set(): TaskGen<void> {}
    }
    const ctx = new Context(task, mod, null, null);
    expect(() => drive(new PlainRef().del(ctx))).toThrow(
        "backolon.eval.not_deletable",
    );
});

testTest(test, "del builtin", (vm) => {
    expect(evalIn(vm, "let x = 1\ndel x\nlet x = 2\nx")).toBe(2);
    expect(() => evalIn(vm, "let y = 1\ndel y\ny")).toThrow(
        "backolon.variable.nonexistent",
    );
    expect(evalIn(vm, "let o = [a: 1, b: 2]\ndel o.a\no.b")).toBe(2);
    expect(() => evalIn(vm, "let o = [a: 1, b: 2]\ndel o.a\no.a")).toThrow(
        "backolon.eval.no_attribute",
    );
    expect(evalIn(vm, 'let o = [a: 1]\ndel o.("a")\no.("a")')).toBeUndefined();
    // a reference value deletes through itself
    expect(evalIn(vm, "let x = 1\ndel(&x)\nlet x = 3\nx")).toBe(3);
    expect(() => evalIn(vm, "let x = 1\nlet r = &x\ndel(*r)\nx")).toThrow(
        "backolon.variable.nonexistent",
    );
    expect(() => evalIn(vm, "del 5")).toThrow("backolon.del.not_a_reference");
    expect(() => evalIn(vm, "del fixed", {}, { fixed: 1 })).toThrow(
        "backolon.variable.readonly",
    );
});

import { parseToCST } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { expect, test } from "bun:test";
import {
    BackolonVM,
    Context,
    deleteRef,
    Importer,
    IndexResolver,
    Module,
    Ref,
    Task,
    type TaskGen,
} from "../src";

const makeVM = () => {
    const vm = new BackolonVM(new Importer(new IndexResolver(), []));
    vm.builtins = new Module([], new URL("test:///builtins.bk"), null);
    return vm;
};

let n = 0;
const drive = <T>(gen: TaskGen<T>): T => {
    let step = gen.next();
    while (!step.done) step = gen.next(step.value);
    return step.value;
};

const evalIn = (
    vm: BackolonVM,
    source: string,
    seeds: Record<string, any> = {},
    consts: Record<string, any> = {},
) => {
    const url = new URL(`test:///del${n++}.bk`);
    const mod = vm.createAndCacheModule(url, null);
    for (const [k, v] of Object.entries(seeds)) mod.add(k, v);
    for (const [k, v] of Object.entries(consts)) mod.const(k, v);
    const task = new Task(vm, "test", 0);
    const form = condenseCST(
        parseToCST(
            source,
            url,
            0,
            "exprs",
            mod.grammar,
            "exprs",
            "BAD",
            mod.memo,
        ),
    );
    return drive(task.eval(form, new Context(task, mod, null, null), []));
};

test("__delattr__", () => {
    const vm = makeVM();
    expect(
        evalIn(vm, "let o = [a: 1, b: 2]\nlet r = &o.a\nr.__del__()\no.b"),
    ).toBe(2);
    expect(() =>
        evalIn(vm, "let o = [a: 1, b: 2]\nlet r = &o.a\nr.__del__()\no.a"),
    ).toThrow(/backolon\.eval\.no_attribute/);
});
test("__delitem__", () => {
    const vm = makeVM();
    expect(
        evalIn(vm, 'let o = [a: 1]\nlet r = &o.("a")\nr.__del__()\no.("a")'),
    ).toBeUndefined();
});
test("Map entry", () => {
    const vm = makeVM();
    expect(
        evalIn(vm, 'let m = %[k: 1, j: 2]\nlet r = &m.("k")\nr.__del__()\n#m'),
    ).toBe(1);
});
test("variable binding", () => {
    const vm = makeVM();
    expect(evalIn(vm, "let x = 1\nlet r = &x\nr.__del__()\nlet x = 2\nx")).toBe(
        2,
    );
    expect(() => evalIn(vm, "let y = 1\nlet r = &y\nr.__del__()\ny")).toThrow(
        "backolon.variable.nonexistent",
    );
});
test("constant binding (error)", () => {
    const vm = makeVM();
    expect(() =>
        evalIn(vm, "let r = &fixed\nr.__del__()", {}, { fixed: 1 }),
    ).toThrow("backolon.variable.readonly");
});
test("env member", () => {
    const vm = makeVM();
    const env = new Module([], new URL("test:///env.bk"), null);
    env.add("thing", 42);
    evalIn(vm, "let r = &env.thing\nr.__del__()", { env });
    expect(env.get("thing")[1]).toBe(false);
});
test("None", () => {
    const vm = makeVM();
    expect(
        evalIn(vm, "let r = &nothing?.a\nr.__del__()\nnothing?.a", {
            nothing: null,
        }),
    ).toBeNull();
});
test("audit event", () => {
    const vm = makeVM();
    const o: Record<string, any> = { a: 1, b: 2 };
    const events: any[] = [];
    vm.on("object_del_prop", (p) => events.push(p));
    evalIn(vm, "let r = &o.a\nr.__del__()", { o });
    expect(events).toEqual([["a", o]]);
    expect(o).toEqual({ b: 2 });
});
test("deleteRef directly", () => {
    const vm = makeVM();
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
    const vm = makeVM();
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

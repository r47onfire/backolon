import { parseToCST } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { expect, test } from "bun:test";
import {
    AttrRef,
    BackolonVM,
    Builtin,
    Context,
    Importer,
    IndexResolver,
    Module,
    None,
    RefWrapper,
    Signature,
    Task,
    type TaskGen,
} from "../src";

const makeVM = () => {
    const vm = new BackolonVM(new Importer(new IndexResolver(), []));
    vm.builtins = new Module([], new URL("test:///builtins.bk"), null);
    return vm;
};

let n = 0;
const evalIn = (
    vm: BackolonVM,
    source: string,
    seeds: Record<string, any> = {},
) => {
    const url = new URL(`test:///refp${n++}.bk`);
    const mod = vm.createAndCacheModule(url, null);
    for (const [k, v] of Object.entries(seeds)) mod.add(k, v);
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
    const gen: TaskGen<any> = task.eval(
        form,
        new Context(task, mod, null, null),
        [],
    );
    let step = gen.next();
    while (!step.done) step = gen.next(step.value);
    return step.value;
};

test("member gets reffed", () => {
    const vm = makeVM();
    expect(
        evalIn(vm, "let inc = fn(&r) *r += 1\nlet o = [n: 41]\ninc(o.n)\no.n"),
    ).toBe(42);
});
test("explicit ref works ok", () => {
    const vm = makeVM();
    expect(evalIn(vm, "let inc = fn(&r) *r += 1\nlet x = 1\ninc(&x)\nx")).toBe(
        2,
    );
});
test("plain value cannot be reffed", () => {
    const vm = makeVM();
    expect(() => evalIn(vm, "let inc = fn(&r) *r += 1\ninc(5)")).toThrow(
        "backolon.operator.unary.wrong_type",
    );
});
test("None ref gets passed in ok and does not error", () => {
    const vm = makeVM();
    expect(
        evalIn(vm, "let read = fn(&r) *r\nread(nothing?.a)", {
            nothing: null,
        }),
    ).toBeNull();
});
test("default does the same thing", () => {
    const vm = makeVM();
    expect(evalIn(vm, "let fb = 10\nlet get = fn(&r = fb) *r\nget()")).toBe(10);
});
test("rest param with refs", () => {
    const vm = makeVM();
    const o = { a: 1, b: 2 };
    const refs = evalIn(vm, "let collect = fn(...&rs) rs\ncollect(o.a, o.b)", {
        o,
    });
    expect(refs).toHaveLength(2);
    expect(refs[0]).toBeInstanceOf(AttrRef);
    expect(refs[0].container).toBe(o);
    expect(refs[0].key).toBe("a");
    expect(refs[1].key).toBe("b");
});
test("host signature can whitelist any wrapper", () => {
    const vm = makeVM();
    const sig: Signature<["x"], never, [], never> = {
        head: ["x"],
        tail: [],
        byName: { x: { kind: "normal", wrappers: [RefWrapper] } },
    };
    const grab = new Builtin((_ctx: any, x: any) => x, sig);
    const o = { n: 5 };
    const got = evalIn(vm, "grab(o.n)", { grab, o });
    expect(got).toBeInstanceOf(AttrRef);
    expect(got.container).toBe(o);
    // an argument producing no wrapper passes through as its value
    expect(evalIn(vm, "grab(5)", { grab })).toBe(5);
    // NoneWrapper is a RefWrapper, so a dead chain binds the None
    const dead = evalIn(vm, "grab(nothing?.a)", { grab, nothing: null });
    expect(dead).toBeInstanceOf(None);
});

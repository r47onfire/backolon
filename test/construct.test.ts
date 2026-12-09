import { parseToCST } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { expect, test } from "bun:test";
import {
    BackolonVM,
    Builtin,
    Context,
    Importer,
    IndexResolver,
    Module,
    ONE_ARG_SIG,
    Task,
    type Signature,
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
    const url = new URL(`test:///new${n++}.bk`);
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

class Widget {
    constructor(readonly n: string) {}
}
function Legacy(this: any, n: string) {
    this.n = n;
}

test.todo("lambda::()", () => {
    const vm = makeVM();
    const C = evalIn(vm, "fn(v) @v = v");
    const p = evalIn(vm, "C::(42)", { C });
    expect(p.v).toBe(42);
    expect(Reflect.getPrototypeOf(p)).toBe(C.prototype);
    expect(p).not.toBe(C);
});
test.todo("member::()", () => {
    const vm = makeVM();
    expect(evalIn(vm, "let o = [C: fn(v) @v = v]\nlet p = o.C::(7)\np.v")).toBe(
        7,
    );
    // a construct call is a postfix form, so a member chain just
    // reads the constructed object -- no parentheses to omit
    expect(evalIn(vm, "let C = fn() @v = 3\nC::().v")).toBe(3);
});
test.todo("constructor defaults", () => {
    const vm = makeVM();
    expect(evalIn(vm, "let C = fn(v = 5) @v = v\nlet p = C::()\np.v")).toBe(5);
    expect(evalIn(vm, "let C = fn(v = 5) @v = v\nlet p = C::(9)\np.v")).toBe(9);
});
test.todo("builtin as constructor", () => {
    const vm = makeVM();
    const gadget = new Builtin(function (this: any, _ctx: any, x: any) {
        this.tag = x;
    }, ONE_ARG_SIG);
    const made = evalIn(vm, 'gadget::("g")', { gadget });
    expect(made.tag).toBe("g");
    expect(made).not.toBe(gadget);
});
test("normal JS class", () => {
    const vm = makeVM();
    const w = evalIn(vm, 'Widget::("w")', { Widget });
    expect(w).toBeInstanceOf(Widget);
    expect(w.n).toBe("w");
    expect(evalIn(vm, 'let p = Legacy::("x")\np.n', { Legacy })).toBe("x");
});
test("calls __new__", () => {
    const vm = makeVM();
    const build = evalIn(vm, "fn(x) [built: x]");
    const obj = { __new__: build };
    expect(evalIn(vm, "obj::(5)", { obj })).toEqual({ built: 5 });
    // and from inside the language
    expect(evalIn(vm, "let o = [__new__: fn(x) [built: x]]\no::(5)")).toEqual({
        built: 5,
    });
});
test("override __new__", () => {
    const vm = makeVM();
    // the shape a future class statement takes: a callable whose
    // __new__ makes instances and whose invocation is an error
    const k: any = new Builtin(
        () => {
            throw new Error("a class is not callable");
        },
        { head: [], tail: [], byName: {} } as Signature<[], never, [], never>,
    );
    k.__new__ = new Builtin((_ctx: any, x: any) => ({ made: x }), {
        head: ["x"],
        tail: [],
        byName: { x: { kind: "normal" } },
    } as Signature<["x"], never, [], never>);
    expect(evalIn(vm, "k::(3)", { k })).toEqual({ made: 3 });
    expect(() => evalIn(vm, "k()", { k })).toThrow();
});
test("constructing what is not callable fails", () => {
    const vm = makeVM();
    expect(() => evalIn(vm, "5::()")).toThrow(
        "backolon.call.not_constructible",
    );
    expect(() => evalIn(vm, "let x = 5\nx::()")).toThrow(
        "backolon.call.not_constructible",
    );
    expect(() => evalIn(vm, "nothing?.C::()", { nothing: null })).toThrow(
        "backolon.call.not_constructible",
    );
});

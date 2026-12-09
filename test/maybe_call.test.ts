import { parseToCST } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { expect, test } from "bun:test";
import {
    BackolonVM,
    Context,
    Importer,
    IndexResolver,
    Module,
    None,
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
    const url = new URL(`test:///maybe${n++}.bk`);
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

test("null call", () => {
    const vm = makeVM();
    expect(evalIn(vm, "nothing?.()", { nothing: null })).toBeNull();
    expect(
        evalIn(vm, "alsonothing?.()", { alsonothing: undefined }),
    ).toBeUndefined();
});
test("member maybe-call", () => {
    const vm = makeVM();
    expect(
        evalIn(vm, "let o = [m: nothing]\no.m?.()", { nothing: null }),
    ).toBeNull();
    expect(evalIn(vm, "let o = [m: fn() 42]\no.m?.()")).toBe(42);
    expect(evalIn(vm, "let f = fn(x) x * 2\nf?.(21)")).toBe(42);
});
test("args of null call aren't evaluated", () => {
    const vm = makeVM();
    expect(
        evalIn(vm, "let c = 0\nlet inc = fn() c = c + 1\nnothing?.(inc())\nc", {
            nothing: null,
        }),
    ).toBe(0);
    expect(
        evalIn(
            vm,
            "let c = 0\nlet inc = fn() c = c + 1\nlet f = fn(x) x\n[f?.(inc()), c]",
        ),
    ).toEqual([1, 1]);
});
test("result of none chain is none", () => {
    const vm = makeVM();
    expect(evalIn(vm, "nothing?.b?.()", { nothing: null })).toBeInstanceOf(
        None,
    );
    // and the chain reads on as the null it started from
    expect(evalIn(vm, "nothing?.b?.()?.c", { nothing: null })).toBeNull();
});
test("only null is excused and only when it's an explicit null call", () => {
    const vm = makeVM();
    expect(() => evalIn(vm, "let x = 5\nx?.()")).toThrow(
        "backolon.call.not_callable",
    );
    // a plain call on null still fails
    expect(() => evalIn(vm, "nothing()", { nothing: null })).toThrow(
        "backolon.call.not_callable",
    );
});

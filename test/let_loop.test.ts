import { parseToCST } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { expect, test } from "bun:test";
import { BackolonVM, Context, Importer, IndexResolver, Task } from "../src";

const makeVM = () => new BackolonVM(new Importer(new IndexResolver(), []));

let n = 0;
const evalIn = (vm: BackolonVM, src: string) => {
    const url = new URL(`test:///mod${n++}.bk`);
    const mod = vm.createAndCacheModule(url, null);
    const task = new Task(vm, "test", 0);
    const form = condenseCST(
        parseToCST(src, url, 0, "exprs", mod.grammar, "exprs", "BAD", mod.memo),
    );
    const gen = task.eval(form, new Context(task, mod, null, null), []);
    let step = gen.next();
    while (!step.done) step = gen.next(step.value);
    return step.value;
};

test("works as a recursive function", () => {
    const vm = makeVM();
    expect(
        evalIn(
            vm,
            [
                "let(loop) i = 1, acc = 0 in",
                "    if i > 10 then acc else loop(i + 1, acc + i) end",
                "end",
            ].join("\n"),
        ),
    ).toBe(55);
});
test("doesn't have to be used", () => {
    const vm = makeVM();
    expect(evalIn(vm, "let(again) x = 5 in x * 2 end")).toBe(10);
});
test("doesn't have to be a tail call", () => {
    const vm = makeVM();
    expect(
        evalIn(
            vm,
            [
                "let(fib) n = 15 in",
                "    if n <= 1 then n else fib(n - 1) + fib(n - 2) end",
                "end",
            ].join("\n"),
        ),
    ).toBe(610);
});
test("recursion limit test", () => {
    const vm = makeVM();
    expect(
        evalIn(
            vm,
            [
                "let(loop) n = 500, acc = 0 in",
                "    if n <= 0 then acc else loop(n - 1, acc + 1) end",
                "end",
            ].join("\n"),
        ),
    ).toBe(500);
});
test("destructuring bindings every iteration", () => {
    const vm = makeVM();
    expect(
        evalIn(
            vm,
            [
                "let(loop) [a, b] = [1, 2], n = 0 in",
                "    if n >= 3 then a + b else loop([a + b, a], n + 1) end",
                "end",
            ].join("\n"),
        ),
    ).toBe(11);
});
test("bare binding is still null on first run", () => {
    const vm = makeVM();
    expect(
        evalIn(
            vm,
            [
                "let(loop) x, n = 0 in",
                "    if n >= 1 then x else loop(9, 1) end",
                "end",
            ].join("\n"),
        ),
    ).toBe(9);
});
test("name is scoped to the block", () => {
    const vm = makeVM();
    expect(() => evalIn(vm, "let(loop) x = 1 in x end\nloop")).toThrow(
        "backolon.variable.nonexistent",
    );
    // the initial value cannot see the loop name (or the other bindings):
    expect(() => evalIn(vm, "let(loop) x = loop in x end")).toThrow(
        "backolon.variable.nonexistent",
    );
});
test("normal arity errors", () => {
    const vm = makeVM();
    expect(() => evalIn(vm, "let(loop) x = 1 in loop(1, 2) end")).toThrow(
        "backolon.call.too_many_arguments",
    );
});
test("return is not injected and is the enclosing *explicit* function", () => {
    const vm = makeVM();
    expect(
        evalIn(
            vm,
            [
                "let f = fn(x)",
                "    let(loop) y = x in",
                "        return 3",
                "    end",
                "    return 5",
                "end",
                "f(0)",
            ].join("\n"),
        ),
    ).toBe(3);
});

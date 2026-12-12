import { expect, test } from "bun:test";
import { ALL_TAGS, Module, objectEntries, parseDoc } from "../src";
import { evalIn, makeVMWithBuiltins } from "./utils";

const items = objectEntries(makeVMWithBuiltins().modules).flatMap(
    ([modname, mod]) =>
        mod instanceof Module
            ? [
                  ...(mod.bindings
                      .entries()
                      .flatMap(([itemname, item]) =>
                          /^__.+__$/.test(String(itemname))
                              ? []
                              : ([
                                    [
                                        String(modname) +
                                            "." +
                                            String(itemname),
                                        item?.__doc__ ?? mod.docs.get(itemname),
                                    ],
                                ] as const),
                      ) ?? []),
              ]
            : [],
);
const ok = items.filter(([, doc]) => doc);
const todo = items.filter(([, doc]) => !doc);
test.each(ok)("%s", (name, doc) => {
    console.log(JSON.stringify(parseDoc(doc, ALL_TAGS)));
});
test.todo.each(todo)("%s", (name, doc) => {
    parseDoc(doc, ALL_TAGS);
});

test("a lambda's first literal string is its docstring", () => {
    const vm = makeVMWithBuiltins();
    expect(
        evalIn(vm, 'let f = fn(x) do "doubles x"; x * 2 end\nf.__doc__'),
    ).toBe("doubles x");
    expect(
        evalIn(vm, 'let f = fn(x)\n    "doubles x"\n    x * 2\nend\nf.__doc__'),
    ).toBe("doubles x");
    expect(evalIn(vm, "let f = fn(x) do 'raw doc'; x end\nf.__doc__")).toBe(
        "raw doc",
    );
    // escapes are evaluated, like any other string literal
    expect(
        evalIn(vm, 'let f = fn(x) do "line one\\nline two"; x end\nf.__doc__'),
    ).toBe("line one\nline two");
    // a string with interpolations is not pure, so not a docstring
    expect(
        evalIn(vm, 'let f = fn(x) do "value is \\(x)"; x end\nf.__doc__'),
    ).toBeUndefined();
    expect(evalIn(vm, "let f = fn(x) x * 2\nf.__doc__")).toBeUndefined();
    // the docstring statement still runs (and is discarded) on every call
    expect(evalIn(vm, 'let f = fn(x) do "doubles x"; x * 2 end\nf(21)')).toBe(
        42,
    );
});

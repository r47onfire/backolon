import { test } from "bun:test";
import { FunctionOrMacroParsers, objectEntries, parseDoc } from "../src";
import { makeVMWithBuiltins } from "./utils";

const items = objectEntries(makeVMWithBuiltins().modules).flatMap(
    ([modname, mod]) => [
        ...(mod?.bindings
            ?.entries()
            .flatMap(([itemname, item]) =>
                /^__.+__$/.test(String(itemname))
                    ? []
                    : ([
                          [
                              String(modname) + "." + String(itemname),
                              item?.__doc__ ?? mod.docs.get(itemname),
                          ],
                      ] as const),
            ) ?? []),
    ],
);
const ok = items.filter(([, doc]) => doc);
const todo = items.filter(([, doc]) => !doc);
test.each(ok)("%s", (name, doc) => {
    console.log(JSON.stringify(parseDoc(doc, FunctionOrMacroParsers)));
});
test.todo.each(todo)("%s", (name, doc) => {
    parseDoc(doc, FunctionOrMacroParsers);
});

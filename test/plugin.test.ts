import { expect, test } from "bun:test";
import { join } from "node:path";
import plugin from "../src/plugin";
import { bkBody } from "../src/runtime/stdlib/bkBody.bundled";

test("plugin redirects bkBody to the bundled implementation", () => {
    let onResolve: any;
    plugin.setup({
        onResolve: (_opts: any, cb: any) => {
            onResolve = cb;
        },
        onLoad: () => {},
    } as any);
    const importer = join(process.cwd(), "src/runtime/stdlib/moduleHelper.ts");
    expect(onResolve({ path: "./bkBody", importer })).toEqual({
        path: join(process.cwd(), "src/runtime/stdlib/bkBody.bundled.ts"),
    });
    // Someone else's ./bkBody import is left alone.
    expect(
        onResolve({ path: "./bkBody", importer: "/elsewhere/main.ts" }),
    ).toBeUndefined();
});

test("bundled bkBody passes the frozen-CST thunk through", () => {
    const thunk = () => ({}) as any;
    expect(bkBody(thunk, "core:sort")).toBe(thunk);
    expect(() => bkBody("sort.bk", "core:sort")).toThrow("frozen CST");
});

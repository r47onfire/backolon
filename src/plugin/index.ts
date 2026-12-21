import { CSTNode, parseToCST, Span } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { BunPlugin } from "bun";
import { deflateSync, strToU8 } from "fflate";
import { readFileSync } from "fs";
import { dirname, join, relative } from "path";
import { NamespaceResolver, sloink } from "sloink";
import { backolonGrammar } from "../runtime";

/**
 * [ESBuild](https://esbuild.github.io/plugins/) or
 * [Bun](https://bun.com/docs/bundler/plugins) plugin that loads `.bk` files as
 * their {@link condenseCST|condensed} Backolon {@link CSTNode|CST}.
 */
const plugin: BunPlugin = {
    name: "esbuild-plugin-backolon",
    setup(build) {
        // Bundled, each .bk import is already a frozen-CST thunk, so bkBody
        // needs neither node:fs nor the parser: redirect moduleHelper's
        // ./bkBody import to the bundled implementation sitting next to it.
        // (Unbundled, bkBody.ts reads and parses the .bk path instead.)
        build.onResolve({ filter: /^\.\/bkBody$/ }, (args) => {
            if (
                !args.importer
                    .replaceAll("\\", "/")
                    .endsWith("src/runtime/stdlib/moduleHelper.ts")
            )
                return undefined;
            return {
                path: join(dirname(args.importer), "bkBody.bundled.ts"),
            };
        });
        build.onLoad({ filter: /\.bk$/ }, (args) => {
            const javascript = convertAST(args.path);
            return {
                contents: javascript,
                loader: "js",
            };
        });
    },
};
export default plugin;

export function toFrozen(src: string, moduleName: URL) {
    const parsed = condenseCST(
        parseToCST(src, moduleName, 0, "exprs", backolonGrammar, "exprs"),
    );
    const stringified = JSON.stringify(
        sloink(parsed, new NamespaceResolver({ CSTNode, Span })),
    );
    return `import { CSTNode, Span } from "@r47onfire/nebula";
import { strFromU8, inflateSync } from "fflate";
import { unsloink, NamespaceResolver } from "sloink";

/*

${src.replaceAll("*/", "*)")}

*/
let _sourceCache, _astCache;
export const source = /* @__PURE__ */ () => _sourceCache ??= strFromU8(inflateSync(Uint8Array.fromBase64(${JSON.stringify(deflateSync(strToU8(src)).toBase64())})));
export const ast = /* @__PURE__ */ () => _astCache ??= unsloink(${stringified}, new NamespaceResolver({ CSTNode, Span }));
export default ast;
`;
}

function convertAST(file: string) {
    const text = readFileSync(file, "utf8");
    const name = new URL("frozen://" + relative(process.cwd(), file));
    return toFrozen(text, name);
}

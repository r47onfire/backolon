import { CSTNode, parseToCST, Span } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { BunPlugin } from "bun";
import { deflateSync, strFromU8, strToU8 } from "fflate";
import { readFileSync } from "fs";
import { relative } from "path";
import { NamespaceResolver, sloink } from "sloink";
import { backolonGrammar } from "../runtime";

/**
 * [ESBuild](https://esbuild.github.io) or [Bun](https://bun.com) plugin that
 * loads `.bk` files as their Backolon AST.
 */
const plugin: BunPlugin = {
    name: "esbuild-plugin-backolon",
    setup(build) {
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
import { inflateSync, strFromU8, strToU8 } from "fflate";
import { unsloink, NamespaceResolver } from "sloink";

/*

${src.replaceAll("*/", "*)")}

*/
export const source = /* @__PURE__ */ strFromU8(inflateSync(strToU8(${JSON.stringify(strFromU8(deflateSync(strToU8(src))))})));
export const ast = /* @__PURE__ */ unsloink(JSON.parse(${JSON.stringify(stringified)}), new NamespaceResolver({ CSTNode, Span }));
export default ast;
`;
}

function convertAST(file: string) {
    const text = readFileSync(file, "utf8");
    const name = new URL("frozen://" + relative(file, process.cwd()));
    return toFrozen(text, name);
}

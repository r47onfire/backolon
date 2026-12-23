import { CSTNode, parseToCST, Span } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { BunPlugin } from "bun";
import { createHash } from "crypto";
import { deflateSync, strToU8 } from "fflate";
import {
    existsSync,
    mkdirSync,
    readFileSync,
    renameSync,
    writeFileSync,
} from "fs";
import { join, relative } from "path";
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
        build.onLoad({ filter: /\.bk$/ }, async (args) => {
            // Workaround for Bun lacking watchFiles (oven-sh/bun#4689):
            // importing the file as text registers it with Bun's runtime
            // watcher, so `bun --watch scripts/build.ts` rebuilds on .bk
            // changes.
            const text = await import(args.path + "?", {
                with: { type: "text" },
            })
                .then((m) => m.default as string)
                // Import failure means esbuild: read the file ourselves;
                // esbuild respects the watchFiles returned below.
                .catch(() => readFileSync(args.path, "utf8"));
            const javascript = convertAST(args.path, text);
            return {
                contents: javascript,
                loader: "js",
                watchFiles: [args.path],
            } as never;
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

const cacheDir = join(process.cwd(), "node_modules/.cache/backolon");
// Compiler stamp: grammar or output-format changes bust the cache.
const compilerStamp = createHash("sha256")
    .update(JSON.stringify(backolonGrammar))
    .update(toFrozen.toString())
    .update(condenseCST.toString())
    .digest("hex");

function convertAST(file: string, text: string) {
    const rel = relative(process.cwd(), file);
    const key = createHash("sha256")
        .update(compilerStamp)
        .update(rel)
        .update(text)
        .digest("hex");
    const cacheFile = join(cacheDir, key + ".js");
    if (existsSync(cacheFile)) return readFileSync(cacheFile, "utf8");
    const javascript = toFrozen(text, new URL("frozen://" + rel));
    mkdirSync(cacheDir, { recursive: true });
    const tmp = cacheFile + "." + process.pid + ".tmp";
    writeFileSync(tmp, javascript);
    renameSync(tmp, cacheFile);
    return javascript;
}

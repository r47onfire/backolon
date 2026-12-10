import Prism from "prismjs";
import { parse } from "node-html-parser";
import plugin from "../src/plugin";
import { build } from "./build-common.js";
import { docsToHTML } from "./build-docs";
import { compileAllBackolonDocs } from "./doc-extract";

await build({
    splitting: true,
    // minify: true,
    entrypoints: [
        "website/index.html",
        "website/repl/index.html",
        "website/docs/index.html",
    ],
    outdir: "./docs",
    naming: {
        entry: "[dir]/[name].[ext]",
        chunk: "[dir]/[hash].[ext]",
        asset: "[dir]/[hash].[ext]",
    },
    plugins: [
        plugin,
        {
            name: "HTML_PROCESS",
            setup(build) {
                build.onLoad({ filter: /\.html$/ }, async (args) => {
                    const html = await Bun.file(args.path).text();
                    const dom = parse(html);
                    // 1. syntax highlighting
                    Prism.highlightAllUnder(dom as any);
                    backolonHighlighting(dom as any);

                    // 2. If we're on the docs page, insert the documentation stuffs
                    const docEl = dom.querySelector("#__DOCS_CONTENT__");
                    if (docEl) {
                        docEl.removeAttribute("id");
                        const { html, sidebar } = docsToHTML(
                            compileAllBackolonDocs(),
                        );
                        docEl.innerHTML = html;

                        const sidebarEl =
                            dom.querySelector("#__DOCS_SIDEBAR__")!;
                        sidebarEl.removeAttribute("id");
                        sidebarEl.innerHTML = sidebar;
                    }
                    return {
                        contents: dom.outerHTML,
                        loader: "html",
                    };
                });
            },
        },
    ],
});

console.log("Web Build OK");

function backolonHighlighting(el: HTMLElement) {
    const backolonElements = el.querySelectorAll(".language-backolon");
    console.log([...backolonElements].map((e) => e.innerHTML));
}

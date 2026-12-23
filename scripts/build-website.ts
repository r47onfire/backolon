import Prism from "prismjs";
import { parseHTML } from "linkedom";
import plugin from "../src/plugin";
import { build } from "./build-common.js";
import { docsToHTML } from "./build-docs";
import { highlightToHTML } from "../src/highlight";
import { compileAllBackolonDocs } from "./doc-extract";

await build({
    watch: process.argv.includes("--watch"),
    splitting: true,
    minify: true,
    entrypoints: [
        "website/index.html",
        "website/404.html",
        "website/repl/index.html",
        "website/docs/index.html",
    ],
    outdir: "./docs",
    // 404 could be anywhere so make sure it's all rooted
    publicPath: "/",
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
                    const { document } = parseHTML(html);
                    // 1. syntax highlighting
                    Prism.highlightAllUnder(document as any);
                    backolonHighlighting(document as any);

                    // 2. If we're on the docs page, insert the documentation stuffs
                    const docEl = document.querySelector("#__DOCS_CONTENT__");
                    if (docEl) {
                        docEl.removeAttribute("id");
                        const { html, sidebar } = docsToHTML(
                            compileAllBackolonDocs(),
                        );
                        docEl.innerHTML = html;

                        const sidebarEl =
                            document.querySelector("#__DOCS_SIDEBAR__")!;
                        sidebarEl.removeAttribute("id");
                        sidebarEl.innerHTML = sidebar;
                    }
                    return {
                        contents: document.toString(),
                        loader: "html",
                    };
                });
            },
        },
    ],
});

// Documentation notebooks are plain nbformat JSON under website/docs/;
// copy them beside the docs page so /repl/?notebook=/docs/<name>.json loads
// them (fetchNotebook parses JSON regardless of extension).
for await (const path of new Bun.Glob("website/docs/**/*.json").scan()) {
    const dest = "docs/" + path.slice("website/".length);
    await Bun.write(dest, Bun.file(path));
}

console.log("Web Build OK");

function backolonHighlighting(el: HTMLElement) {
    for (const code of el.querySelectorAll("code.language-backolon"))
        code.innerHTML = highlightToHTML(code.textContent ?? "");
}

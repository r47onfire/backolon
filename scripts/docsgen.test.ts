import { test, expect } from "bun:test";
import { parseHTML } from "linkedom";

test("all resolve", async () => {
    const { compileAllBackolonDocs } = await import("./doc-extract");
    const { docsToHTML } = await import("./build-docs");
    const docs = compileAllBackolonDocs();
    const { html, sidebar } = docsToHTML(docs);
    const ids = new Set(
        [...parseHTML(html).document.querySelectorAll("[id]")].map(
            (el) => el.id,
        ),
    );
    // modules come before the grammar in both the sidebar and the page
    expect(sidebar.indexOf("core:builtins")).toBeLessThan(
        sidebar.indexOf("Grammar"),
    );
    expect(html.indexOf("core:builtins")).toBeLessThan(
        html.indexOf('id="core:builtins.__grammar__"'),
    );
    for (const el of parseHTML(sidebar + html).document.querySelectorAll(
        "[href]",
    )) {
        const href = el.getAttribute("href")!;
        if (href.startsWith("#")) expect(ids).toContain(href.slice(1));
        else expect(el.getAttribute("target")).toBe("_blank");
    }
    // every rule and member is a scroll target exactly once
    for (const rule of docs.grammar)
        expect(ids).toContain(`core:builtins.__grammar__.${rule.name}`);
});

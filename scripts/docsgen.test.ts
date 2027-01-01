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
    // no separate Grammar heading: syntax rules sit in module sections
    // (the core:grammar Grammar class entry is a member, not a heading)
    expect(sidebar).not.toContain("<summary>Grammar</summary>");
    expect(sidebar).toContain('href="#core:grammar.Grammar"');
    expect(html).not.toContain('id="core:builtins.__grammar__"');
    for (const el of parseHTML(sidebar + html).document.querySelectorAll(
        "[href]",
    )) {
        const href = el.getAttribute("href")!;
        if (href.startsWith("#")) expect(ids).toContain(href.slice(1));
        else expect(el.getAttribute("target")).toBe("_blank");
    }
    // every rule and member is a scroll target exactly once
    for (const mod of docs.modules)
        for (const rule of mod.rules)
            expect(ids).toContain(`${mod.name}.__grammar__.${rule.name}`);
});

test("module grammar patches show up in docs", async () => {
    const { compileAllBackolonDocs } = await import("./doc-extract");
    const { docsToHTML } = await import("./build-docs");
    const docs = compileAllBackolonDocs();
    const builtins = docs.modules.find((m) => m.name === "core:builtins")!;
    const grammarModule = docs.modules.find((m) => m.name === "core:grammar")!;
    // base grammar (addRule patches onto empty) under builtins;
    // core:grammar's \\rule registration and metagrammar rules under it
    expect(builtins.rules.map((r) => r.name)).toContain("reader_macro");
    expect(builtins.rules.map((r) => r.name)).toContain("some_reader_macro");
    for (const name of ["reader_macro_rule", "mg_alternative", "mg_primary"])
        expect(grammarModule.rules.map((r) => r.name)).toContain(name);
    expect(grammarModule.patches.map((p) => p.op)).toContain("addAlt");
    expect(grammarModule.patches.map((p) => p.op)).toContain("addRule");
    // anchored alternative shown in context on the base rule
    const alt = builtins.rules.find((r) => r.name === "some_reader_macro")!;
    expect(alt.patches.join(" ")).toContain("core:grammar");
    expect(alt.patches.join(" ")).toContain("reader_macro_rule");
    // class syntax is core:oop's grammar patch, not builtin grammar
    const oopModule = docs.modules.find((m) => m.name === "core:oop")!;
    expect(builtins.rules.map((r) => r.name)).not.toContain("class");
    expect(oopModule.rules.map((r) => r.name)).toContain("class");
    expect(oopModule.rules.map((r) => r.name)).toContain("class_bases");
    expect(oopModule.patches.map((p) => p.op)).toContain("addRule");
    expect(oopModule.patches.map((p) => p.op)).toContain("addAlt");
    const blockExpr = builtins.rules.find((r) => r.name === "block_expr")!;
    expect(blockExpr.patches.join(" ")).toContain("core:oop");
    for (const name of [
        "super",
        "property",
        "classmethod",
        "staticmethod",
        "isinstance",
        "issubclass",
    ])
        expect(oopModule.members.map((m) => m.name)).toContain(name);
    const { html, sidebar } = docsToHTML(docs);
    expect(html).toContain('id="core:oop.__grammar__.class"');
    expect(html).toContain("Grammar patches");
    expect(html).toContain('id="core:grammar.__grammar__.reader_macro_rule"');
    // sidebar: metagrammar rules nested under core:grammar, after builtins
    expect(sidebar.indexOf("core:grammar")).toBeLessThan(
        sidebar.indexOf("mg_primary"),
    );
});

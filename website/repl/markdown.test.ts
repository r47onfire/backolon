import { describe, expect, test } from "bun:test";
import { notebookTitle, renderMarkdown } from "./markdown";
import { parseNotebook, serializeNotebook } from "./nbformat";

const cell = (cellType: "code" | "markdown", value: string) => ({
    cellType,
    input: { value },
    outputs: [],
    executionCount: null,
});

describe("markdown cells", () => {
    test("nbformat round-trips markdown and code cells", () => {
        const notebook = serializeNotebook([
            cell("markdown", "# Title\n\nprose\n"),
            cell("code", "1 + 2"),
        ]);
        expect(notebook.cells[0]).toEqual({
            cell_type: "markdown",
            source: ["# Title\n", "\n", "prose\n"],
        });
        expect(parseNotebook(JSON.parse(JSON.stringify(notebook)))).toEqual(
            notebook.cells,
        );
    });

    test("parseNotebook defaults missing cell_type to code, drops raw", () => {
        const parsed = parseNotebook({
            cells: [
                { source: ["old"] },
                { cell_type: "raw", source: ["raw"] },
                { cell_type: "markdown", source: "# hi" },
            ],
        });
        expect(parsed?.map((c) => c.cell_type)).toEqual(["code", "markdown"]);
        expect(parsed?.[1]?.source).toEqual(["# hi"]);
    });

    test("title is the first h1 in a markdown cell", () => {
        expect(
            notebookTitle([
                cell("code", "# not prose"),
                cell("markdown", "intro\n\n## sub\n"),
                cell("markdown", "# Real *Title* `code`\n\nbody"),
                cell("markdown", "# Later"),
            ]),
        ).toBe("Real Title code");
        expect(notebookTitle([cell("code", "1")])).toBeUndefined();
        expect(notebookTitle([cell("markdown", "no heading")])).toBeUndefined();
    });

    test("rendering: GFM, alerts, footnotes, heading ids", () => {
        const html = renderMarkdown(
            "# Hi there\n\n> [!NOTE]\n> note\n\n- [x] done\n\ntext[^1]\n\n[^1]: foot\n",
        );
        expect(html).toContain('<h1 id="hi-there">Hi there</h1>');
        expect(html).toContain("markdown-alert-note");
        expect(html).toContain('type="checkbox"');
        expect(html).toContain("footnote-1");
    });

    test("rendering: raw HTML escaped, unsafe links dropped", () => {
        const html = renderMarkdown(
            "<script>alert(1)</script>\n\n[x](javascript:alert) [y](https://example.com)",
        );
        expect(html).not.toContain("<script>");
        expect(html).toContain("&lt;script&gt;");
        expect(html).not.toContain("javascript:");
        expect(html).toContain('href="https://example.com"');
        expect(html).toContain('rel="noopener noreferrer"');
    });

    test("rendering: backolon fences highlight, others escape", () => {
        const html = renderMarkdown(
            "```backolon\nlet x = 1\n```\n\n```\n<b>\n```",
        );
        expect(html).toContain('class="token keyword"');
        expect(html).toContain("&lt;b&gt;");
    });
});

import { describe, expect, test } from "bun:test";
import { notebookTitle, renderMarkdown } from "./markdown";
import { parseNotebook, serializeNotebook } from "./nbformat";
import { highlightMarkdownSource } from "./prism_shim";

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
                cell("markdown", "# Later"),
            ]),
        ).toBeUndefined();
        expect(
            notebookTitle([
                cell("markdown", "paragraph to start\n\n# Later"),
            ]),
        ).toBeUndefined();
        expect(
            notebookTitle([
                cell("markdown", "# Real *Title* `code`"),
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

    test("rendering: Prism highlights known languages, unknown plain", () => {
        const js = renderMarkdown("```js\nconst x = 1;\n```");
        expect(js).toContain('class="language-js"');
        expect(js).toContain('<span class="token keyword">const</span>');
        const py = renderMarkdown("```python\ndef f():\n    pass\n```");
        expect(py).toContain('class="language-python"');
        expect(py).toContain('<span class="token keyword">def</span>');
        const unknown = renderMarkdown("```nosuchlang\n<b>bold</b>\n```");
        expect(unknown).toContain('class="language-nosuchlang"');
        expect(unknown).toContain("&lt;b&gt;bold&lt;/b&gt;");
        expect(unknown).not.toContain('<span class="token');
    });

    test("markdown source highlighting for the editor", () => {
        const html = highlightMarkdownSource("# Title\n\n**bold** `code`\n");
        expect(html).toContain('class="token title important"');
        expect(html).toContain('class="token bold"');
    });
});

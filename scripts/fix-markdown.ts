/**
 * Unwrap paragraphs in the documentation notebooks (one long line per
 * paragraph). Structure is marked's token tree, the website's renderer: block
 * tokens recurse (blockquote, list), paragraph and list-item text joins its
 * inline tokens, and every other token -- heading, fence, table, hard break --
 * keeps its raw lines. A cell whose rendered HTML would change is left alone.
 * Notebooks are JSON.parse'd and, when a markdown cell changes, written back at
 * four-space indent; already-unwrapped files are not rewritten. Usage: bun run
 * scripts/fix-markdown.ts [--check | --dry-run] [files...]
 */
import { Glob } from "bun";
import { Marked, type Token, type Tokens } from "marked";

const marked = () => new Marked({ gfm: true, breaks: false });

// Join a paragraph's inline tokens onto one line: soft line breaks
// inside a token become spaces, hard breaks (br tokens) stay breaks,
// and a leading [!NOTE]-style alert marker keeps its line.
const inline = (tokens: Token[]): string =>
    tokens
        .map((token, i) => {
            if (token.type === "br") return token.raw;
            const raw = token.raw.replace(/\s*\n\s*/g, " ");
            const alert = i === 0 && raw.startsWith("[!") && raw.includes("] ");
            return alert ? raw.replace("] ", "]\n") : raw;
        })
        .join("")
        .trim();

const indent = (text: string, pad: string, blank = ""): string =>
    text
        .split("\n")
        .map((line) => (line ? pad + line : blank))
        .join("\n");

const block = (token: Token): string => {
    switch (token.type) {
        case "paragraph":
        case "text":
            return inline(token.tokens ?? [token]);
        case "blockquote":
            return indent(
                blocks((token as Tokens.Blockquote).tokens),
                "> ",
                ">",
            );
        case "list":
            const list = token as Tokens.List;
            return list.items
                .map((item, i) => listItem(list, item, i))
                .join(list.loose ? "\n\n" : "\n");
        default:
            return token.raw.replace(/\n$/, "");
    }
};

// Block tokens joined as they were: space tokens carry the blank
// lines between blocks, so raw concatenation is the layout.
const blocks = (tokens: Token[]): string =>
    tokens
        .map((token) => (token.type === "space" ? token.raw : block(token)))
        .join("");

const listItem = (
    list: Tokens.List,
    item: Tokens.ListItem,
    index: number,
): string => {
    // keep the author's marker: -, *, +, or 1. / 1)
    const raw = item.raw.trimStart();
    const marker = list.ordered
        ? `${Number(list.start) + index}${raw[`${list.start}`.length]} `
        : `${raw[0]} `;
    let body = "";
    for (const token of item.tokens) {
        const text = token.type === "space" ? token.raw : block(token);
        if (
            body &&
            token.type !== "space" &&
            !body.endsWith("\n") &&
            !body.endsWith(" ")
        )
            body += "\n";
        body += text;
    }
    const pad = " ".repeat(marker.length);
    return marker + indent(body, pad).slice(marker.length);
};

export const unwrapMarkdown = (source: string): string => {
    const tokens = marked().lexer(source);
    if (tokens.map((t) => t.raw).join("") !== source) return source;
    let out = blocks(tokens);
    if (source.endsWith("\n") && !out.endsWith("\n")) out += "\n";
    if (out === source) return source;
    // Rendered HTML must agree up to whitespace outside <pre>: a
    // joined line renders as a space where the newline was.
    const render = (s: string) =>
        (marked().parse(s) as string)
            .split(/(<pre[\s\S]*?<\/pre>)/)
            .map((part, i) => (i % 2 ? part : part.replace(/\s+/g, " ")))
            .join("");
    return render(out) === render(source) ? out : source;
};

const cellText = (cell: any): string =>
    Array.isArray(cell.source) ? cell.source.join("") : cell.source;

export const fixNotebookText = (text: string): string => {
    const notebook = JSON.parse(text);
    let changed = false;
    for (const cell of notebook.cells ?? []) {
        if (cell.cell_type !== "markdown") continue;
        const before = cellText(cell);
        if (typeof before !== "string") continue;
        const after = unwrapMarkdown(before);
        if (after === before) continue;
        cell.source = Array.isArray(cell.source)
            ? (after.match(/[^\n]*\n|[^\n]+$/g) ?? [])
            : after;
        changed = true;
    }
    return changed ? JSON.stringify(notebook, null, 4) + "\n" : text;
};

if (import.meta.main) {
    const args = process.argv.slice(2);
    const check = args.includes("--check");
    const dryRun = check || args.includes("--dry-run");
    const files = args.filter((a) => !a.startsWith("--"));
    if (files.length === 0)
        for await (const f of new Glob("website/docs/**/*.json").scan("."))
            files.push(f);
    let changed = 0;
    for (const file of files.sort()) {
        const before = await Bun.file(file).text();
        const after = fixNotebookText(before);
        if (after === before) continue;
        changed++;
        console.log(`${dryRun ? "would fix" : "fixed"} ${file}`);
        if (!dryRun) await Bun.write(file, after);
    }
    console.log(
        changed === 0
            ? "all notebooks already unwrapped"
            : `${changed} notebook(s) ${dryRun ? "would change" : "changed"}`,
    );
    if (check && changed > 0) process.exit(1);
}

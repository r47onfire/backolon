import DOMPurify from "dompurify";
import { isArray } from "lib0/array";
import { Marked, type Token, type Tokens } from "marked";
import markedAlert from "marked-alert";
import markedFootnote from "marked-footnote";
import { gfmHeadingId } from "marked-gfm-heading-id";
import { markedHighlight } from "marked-highlight";
import { highlightToHTML } from "../../src";
import { replModule } from "./kernel";
import type { CellType } from "./nbformat";
import { highlightWithPrism } from "./prism_shim";

const escapeHTML = (s: string) =>
    s
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");

/** Only web-safe link targets survive; anything else renders as text. */
const safeHref = (href: string): string | undefined => {
    const trimmed = href.trim();
    if (/^(https?:|mailto:)/i.test(trimmed)) return trimmed;
    // relative, root-relative, fragment, and query links are fine
    if (/^[#/?.]/.test(trimmed) || !/^[a-z][a-z0-9+.-]*:/i.test(trimmed))
        return trimmed;
    return undefined;
};

const marked = new Marked({ gfm: true, breaks: false });
marked.use(
    markedFootnote(),
    gfmHeadingId(),
    markedAlert(),
    markedHighlight({
        highlight(code, lang) {
            if (lang === "backolon" || lang === "bk")
                return highlightToHTML(code, replModule.grammar);
            // unknown language: unchanged text, escaped by the renderer
            return highlightWithPrism(code, lang) ?? code;
        },
    }),
    {
        renderer: {
            // Shared notebooks are untrusted: raw HTML is shown, not run.
            // (DOMPurify below is the second line of defense.)
            html({ text }: Tokens.HTML | Tokens.Tag) {
                return escapeHTML(text);
            },
            code({ text, lang, escaped }: Tokens.Code) {
                // marked-highlight already turned text into highlighted HTML
                // (escaped=true); unknown languages arrive raw and escape here.
                const language = (lang ?? "").trim().split(/\s+/)[0];
                const cls = language
                    ? ` class="language-${escapeHTML(language)}"`
                    : "";
                const body = escaped ? text : escapeHTML(text);
                return `<pre class="markdown-code"><code${cls}>${body}\n</code></pre>\n`;
            },
            link({ href, title, tokens }: Tokens.Link) {
                const text = this.parser.parseInline(tokens);
                const safe = safeHref(href);
                if (!safe) return text;
                const titleAttr = title ? ` title="${escapeHTML(title)}"` : "";
                const external = /^https?:/i.test(safe)
                    ? ` target="_blank" rel="noopener noreferrer"`
                    : "";
                return `<a href="${escapeHTML(safe)}"${titleAttr}${external}>${text}</a>`;
            },
            image({ href, title, text }: Tokens.Image) {
                const safe = safeHref(href);
                if (!safe) return escapeHTML(text);
                const titleAttr = title ? ` title="${escapeHTML(title)}"` : "";
                return `<img src="${escapeHTML(safe)}" alt="${escapeHTML(text)}"${titleAttr} loading="lazy">`;
            },
        },
    },
);

/**
 * Render markdown cell source to sanitized HTML. GFM (tables, task lists,
 * strikethrough), footnotes, heading ids, and GitHub alerts are on; code fences
 * highlight with Prism, ```backolon fences with the notebook grammar.
 */
export const renderMarkdown = (source: string): string => {
    const html = marked.parse(source) as string;
    // DOMPurify needs a DOM; in tests (no window) the renderer's raw-HTML
    // escaping and link filtering above are what runs.
    if (!DOMPurify.isSupported) return html;
    return DOMPurify.sanitize(html, {
        ADD_ATTR: ["target"],
    });
};

// Lexing for the title uses its own instance: marked-footnote keeps
// state on the lexer, and a title scan would corrupt the next render.
const titleLexer = new Marked({ gfm: true, breaks: true });

const inlineText = (tokens: Token[] | undefined): string =>
    (tokens ?? [])
        .map((token) => {
            const t = token as Tokens.Generic;
            if (t.type === "br") return " ";
            if (isArray(t.tokens)) return inlineText(t.tokens);
            return typeof t.text === "string" ? t.text : "";
        })
        .join("");

/**
 * The notebook title: the first level-1 heading in the first markdown cell that
 * has one, as plain text. Undefined when there is none, so the caller can fall
 * back to the default tab title.
 */
export const notebookTitle = ({
    0: firstCell,
}: readonly { cellType: CellType; input: { value: string } }[]):
    string | undefined => {
    if (firstCell && firstCell.cellType === "markdown") {
        const { 0: token } = titleLexer.lexer(firstCell.input.value);
        if (token && token.type === "heading" && token.depth === 1) {
            const title = inlineText(token.tokens).trim();
            if (title) return title;
        }
    }
};

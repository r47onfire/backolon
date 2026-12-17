import type { CSTNode, Grammar } from "@r47onfire/nebula";
import { last } from "lib0/array";
import { BSyntaxError } from "./errors";
import { parseBackolon } from "./parse";
import { backolonGrammar } from "./runtime/builtins/grammar";

/** A span of source with a highlight tag from the grammar's tag combinators. */
export interface HighlightSpan {
    begin: number;
    end: number;
    tag: string;
}

/**
 * Syntax-highlight Backolon source by parsing it and collecting the CST nodes
 * the grammar tagged (keyword, string, comment, ...). Spans nest or are
 * disjoint, never partially overlap -- they come from a tree -- and untagged
 * gaps between them are whitespace or unparseable text, so this also works on
 * incomplete code, e.g. in the REPL. Pass a patched grammar to highlight code
 * written against it.
 */
export const highlightSpans = (
    source: string,
    grammar: Grammar<keyof typeof backolonGrammar> = backolonGrammar,
): HighlightSpan[] => {
    let cst: CSTNode<keyof typeof backolonGrammar>;
    try {
        cst = parseBackolon(
            source + "\n0", // dummy value to ensure trailing comments get consumed
            new URL("highlight:"),
            0,
            "exprs",
            grammar,
            "exprs",
        );
    } catch (e) {
        // Too complex to parse is too complex to highlight.
        if (e instanceof BSyntaxError) return [];
        throw e;
    }
    const spans: HighlightSpan[] = [];
    const walk = (node: CSTNode<keyof typeof backolonGrammar>) => {
        if (node.tag && node.span.begin < source.length)
            spans.push({
                begin: node.span.begin,
                end: Math.min(node.span.end, source.length),
                tag: node.tag,
            });
        node.children.forEach(walk);
    };
    walk(cst);
    // outermost first where spans share a start, so renderers can nest them
    spans.sort((a, b) => a.begin - b.begin || b.end - a.end);
    return spans;
};

const escapeHTML = (s: string) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/**
 * Highlight Backolon source as HTML: each tagged span becomes `<span
 * class="token TAG">`, the class convention Prism themes style, so the existing
 * theme covers most tags and the rest can be themed in CSS.
 */
export const highlightToHTML = (
    source: string,
    grammar?: Grammar<keyof typeof backolonGrammar>,
): string => renderHighlighted(source, grammar);

/**
 * Like highlightToHTML, but each line is wrapped in a block `<span
 * class="code-line">`, so CSS counters can number logical lines and wrapped
 * rows stay aligned. Spans crossing a newline (block comments, multiline
 * strings) close at the end of one line and reopen on the next; the split
 * happens on source positions, never by parsing the HTML back.
 */
export const highlightLinesToHTML = (
    source: string,
    grammar?: Grammar<keyof typeof backolonGrammar>,
    lineClass = "code-line",
): string => renderHighlighted(source, grammar, lineClass);

const renderHighlighted = (
    source: string,
    grammar: Grammar<keyof typeof backolonGrammar> | undefined,
    lineClass?: string,
): string => {
    let html = lineClass ? `<span class="${lineClass}">` : "";
    let pos = 0;
    const open: HighlightSpan[] = [];
    // emit source[pos..end] escaped, breaking lines at newlines when perLine
    const emitText = (end: number) => {
        while (pos < end) {
            const newline = lineClass ? source.indexOf("\n", pos) : -1;
            if (newline === -1 || newline >= end) {
                html += escapeHTML(source.slice(pos, end));
                pos = end;
            } else {
                html += escapeHTML(source.slice(pos, newline));
                // close open spans, end the line, reopen them on the next
                html += "</span>".repeat(open.length) + "</span>";
                html += `<span class="${lineClass}">`;
                for (const span of open)
                    html += `<span class="token ${span.tag}">`;
                pos = newline + 1;
            }
        }
    };
    const closeTo = (index: number) => {
        while (open.length && last(open).end <= index) {
            emitText(last(open).end);
            open.pop();
            html += "</span>";
        }
    };
    for (const span of highlightSpans(source, grammar)) {
        closeTo(span.begin);
        emitText(span.begin);
        html += `<span class="token ${span.tag}">`;
        open.push(span);
        pos = span.begin;
    }
    closeTo(source.length);
    emitText(source.length);
    if (lineClass) html += "</span>";
    return html;
};

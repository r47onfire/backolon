import { describe, expect, test } from "bun:test";
import { highlightLinesToHTML, highlightSpans, highlightToHTML } from "../src";

describe("highlighting", () => {
    test("tagged spans cover the tokens, gaps are whitespace", () => {
        const source = `let f = fn(n) "hi \\(n)" ## comment`;
        const spans = highlightSpans(source);
        expect(spans.map((s) => [s.tag, source.slice(s.begin, s.end)])).toEqual(
            [
                ["keyword", "let"],
                ["name", "f"],
                ["operator", "="],
                ["keyword", "fn"],
                ["punctuation", "("],
                ["name", "n"],
                ["punctuation", ")"],
                ["string", '"'],
                ["string", "hi "],
                ["escape", "\\("],
                ["name", "n"],
                ["escape", ")"],
                ["string", '"'],
                ["comment", "## comment"],
            ],
        );
    });

    test("html nests quoted spans and escapes text", () => {
        expect(highlightToHTML("{ 1 < $x }")).toBe(
            '<span class="token quoted"><span class="token punctuation">{</span> ' +
                '<span class="token number">1</span> ' +
                '<span class="token operator">&lt;</span> ' +
                '<span class="token operator">$</span>' +
                '<span class="token name">x</span> ' +
                '<span class="token punctuation">}</span></span>',
        );
    });

    test("per-line html closes and reopens spans crossing newlines", () => {
        expect(highlightLinesToHTML("##[[ a\nb ##]]\n1")).toBe(
            '<span class="code-line"><span class="token comment">##[[ a</span></span>' +
                '<span class="code-line"><span class="token comment">b ##]]</span></span>' +
                '<span class="code-line"><span class="token number">1</span></span>',
        );
        expect(highlightLinesToHTML("")).toBe(
            '<span class="code-line"></span>',
        );
    });

    test("incomplete code still highlights what parsed", () => {
        const spans = highlightSpans("while i <=");
        expect(spans.map((s) => s.tag)).toContain("keyword");
    });
});

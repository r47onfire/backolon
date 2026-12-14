import { describe, expect, test } from "bun:test";
import { ALL_TAGS, DocMetadata, DocMetadataParser, DocNode, emptyTag, Module, objectEntries, paramTag, parseDoc, parseHeaderAndSummary, parseInline, parseParagraphs } from "../src";
import { evalIn, makeVMWithBuiltins } from "./utils";
describe("inline parsing", () => {
    test.each<[string, string, DocNode[]]>([
        ["blank", "", []],
        ["nothing", "a", ["a"]],
        ["italic", "*a* b", [["i", "a"], " b"]],
        ["bold", "**a** b", [["b", "a"], " b"]],
        ["code", "''a'' b", [["c", "a"], " b"]],
        ["nesting 1", "*''a'' b*", [["i", ["c", "a"], " b"]]],
        ["nesting 2", "*''*a* b'' c", [["i", ["c", ["i", "a"], " b"], " c"]]],
        ["pathological nesting", "***a***b*c**d*e**", [["b", ["i", "a", ["b", ["i", "b"], "c"], "d"], "e"]]],
        ["code does not trump nesting", "''*a* b''", [["c", ["i", "a"], " b"]]],
        ["code can still have escapes inside", "''\\*a\\* b''", [["c", "*a* b"]]],
        ["ref parse 1", "[[abc3!`***$*]]", [["r", "abc3!`***$*"]]],
        ["ref parse 2", "[[ref#path#hash]]", [["r", "ref", "path#hash"]]],
        ["ref parse 3", "[[ref#group:path]]", [["r", "ref", "group:path"]]],
        ["ref parse 4", "[[ref:ref]]", [["r", "ref:ref"]]],
        ["ref parse 5", "[[ref:name#group:path#hash]]", [["r", "ref:name", "group:path#hash"]]],
        ["ref parse inside code", "''(a[[b]])''", [["c", "(a", ["r", "b"], ")"]]],
        ["apostrophe is literal", "don't panic", ["don't panic"]],
        ["apostrophe inside code", "''don't'' panic", [["c", "don't"], " panic"]],
        ["backtick is literal (macro param)", "a `name b", ["a `name b"]],
        ["backtick inside code", "''`name'' b", [["c", "`name"], " b"]],
        ["escaped quote pair is literal", String.raw`\''not code\''`, ["''not code''"]],
    ])("%s", (_, input, expected) => {
        expect(parseInline(input)).toEqual(expected);
    });
});
describe("paragraph parsing", () => {
    test.each<[string, string[], DocNode[]]>([
        ["empty", [], []],
        ["blank", [""], [["p"]]],
        ["normal paragraph 1", ["a"], [["p", "a"]]],
        [
            "normal paragraph 2",
            ["a", "a"],
            [
                ["p", "a"],
                ["p", "a"],
            ],
        ],
        ["bulleted list", ["* a", "* a"], [["u", ["l", null, "a"], ["l", null, "a"]]]],
        ["numbered list", ["1. a", "2. a"], [["o", ["l", 1, "a"], ["l", 2, "a"]]]],
        [
            "list with paragraphs on one side",
            ["a", "* a", "* a"],
            [
                ["p", "a"],
                ["u", ["l", null, "a"], ["l", null, "a"]],
            ],
        ],
        [
            "list with paragraphs on both sides",
            ["a", "* a", "* a", "a"],
            [
                ["p", "a"],
                ["u", ["l", null, "a"], ["l", null, "a"]],
                ["p", "a"],
            ],
        ],
        [
            "mixed list types",
            ["* a", "1. a", "* a", "100. a"],
            [
                ["u", ["l", null, "a"]],
                ["o", ["l", 1, "a"]],
                ["u", ["l", null, "a"]],
                ["o", ["l", 100, "a"]],
            ],
        ],
    ])("%s", (_, input, expected) => {
        expect(parseParagraphs(input)).toEqual(expected);
    });
});
describe("tag parsing ok", () => {
    test.each<[string, string[], Record<string, DocMetadataParser>, DocMetadata[], string[]]>([
        ["no tags", ["a", "b"], {}, [], ["a", "b"]],
        ["single flag tag", [".a", ".a"], { a: emptyTag }, [{ tag: "a" }, { tag: "a" }], []],
        ["nested tag", [".a", "..a", ".a"], { a: emptyTag }, [{ tag: "a", groups: [{ tag: "a" }] }, { tag: "a" }], []],
        ["double nested tag", [".a", "..a", "...a", ".a"], { a: emptyTag }, [{ tag: "a", groups: [{ tag: "a", groups: [{ tag: "a" }] }] }, { tag: "a" }], []],
        ["blank tag to reset", [".a", ". b", "c"], { a: emptyTag }, [{ tag: "a" }], ["b", "c"]],
    ])("%s", (_, lines, parsers, expectedMeta, expectedRest) => {
        expect(parseHeaderAndSummary(lines, parsers)).toEqual([expectedMeta, expectedRest]);
    });
    describe("param tag", () => {
        test.each<[string, string, DocMetadata]>([
            ["simple param", ".t {a} b - c", { tag: "t", type: ["c", "a"], name: "b", flags: [], default: undefined, description: [["p", "c"]] }],
            ["optional param", ".t {a} [b=c] - d", { tag: "t", type: ["c", "a"], name: "b", flags: [], default: ["c", "c"], description: [["p", "d"]] }],
            ["rest param", ".t {a} ...b", { tag: "t", type: ["c", "a"], name: "b", flags: ["rest"], default: undefined, description: [] }],
            ["macro param", ".t {a} `b", { tag: "t", type: ["c", "a"], name: "b", flags: ["macro"], default: undefined, description: [] }],
            ["macro rest param", ".t {a} ...`b", { tag: "t", type: ["c", "a"], name: "b", flags: ["rest", "macro"], default: undefined, description: [] }],
            ["complex type", ".t {(a: b) => c} d - e", { tag: "t", type: ["c", "(a: b) => c"], name: "d", flags: [], default: undefined, description: [["p", "e"]] }],
            ["union type", ".t {a | [b, c]} d - e", { tag: "t", type: ["c", "a | [b, c]"], name: "d", flags: [], default: undefined, description: [["p", "e"]] }],
            ["quoted default", '.t {a} [b="c"] - d', { tag: "t", type: ["c", "a"], name: "b", flags: [], default: ["c", '"c"'], description: [["p", "d"]] }],
            ["name without dash", ".t {a} b c", { tag: "t", type: ["c", "a"], name: "b", flags: [], default: undefined, description: [["p", "c"]] }],
            ["optional type", ".t a - b", { tag: "t", type: undefined, name: "a", flags: [], default: undefined, description: [["p", "b"]] }],
        ])("%s", (_, line, expectedMeta) => {
            expect(parseHeaderAndSummary([line], { t: paramTag })).toEqual([[expectedMeta], []]);
        });
    });
});
describe("tag parsing failures", () => {
    test.each<[string, string[], Record<string, DocMetadataParser>, string]>([
        ["undefined tag", [".abc"], {}, `unknown tag "abc"`],
        ["flag tags with content", [".abc test"], { abc: emptyTag }, '"abc" tag is just a flag and should have no content'],
        [">1 jump in indentation", [".abc", "...abc"], { abc: emptyTag }, "can only go up one level at a time"],
    ])("%s", (_, lines, parsers, expectedError) => {
        expect(() => parseHeaderAndSummary(lines, parsers)).toThrow(expectedError);
    });
});
const items = objectEntries(makeVMWithBuiltins().modules).flatMap(([modname, mod]) => (mod instanceof Module ? [...(mod.bindings.entries().flatMap(([itemname, item]) => (/^__.+__$/.test(String(itemname)) ? [] : ([[String(modname) + "." + String(itemname), item?.__doc__ ?? mod.docs.get(itemname)]] as const))) ?? [])] : []));
const ok = items.filter(([, doc]) => doc);
const todo = items.filter(([, doc]) => !doc);
describe("parse builtin docstrings", () => {
    test.each(ok)("%s", (name, doc) => {
        parseDoc(doc, ALL_TAGS);
    });
    test.todo.each(todo)("%s", (name, doc) => {
        parseDoc(doc, ALL_TAGS);
    });
});
test("a lambda's first literal string is its docstring", () => {
    const vm = makeVMWithBuiltins();
    expect(evalIn(vm, 'let f = fn(x) do "doubles x"; x * 2 end\nf.__doc__')).toBe("doubles x");
    expect(evalIn(vm, 'let f = fn(x)\n    "doubles x"\n    x * 2\nend\nf.__doc__')).toBe("doubles x");
    expect(evalIn(vm, "let f = fn(x) do 'raw doc'; x end\nf.__doc__")).toBe("raw doc");
    // escapes are evaluated, like any other string literal
    expect(evalIn(vm, 'let f = fn(x) do "line one\\nline two"; x end\nf.__doc__')).toBe("line one\nline two");
    // a string with interpolations is not pure, so not a docstring
    expect(evalIn(vm, 'let f = fn(x) do "value is \\(x)"; x end\nf.__doc__')).toBeUndefined();
    expect(evalIn(vm, "let f = fn(x) x * 2\nf.__doc__")).toBeUndefined();
    // the docstring statement still runs (and is discarded) on every call
    expect(evalIn(vm, 'let f = fn(x) do "doubles x"; x * 2 end\nf(21)')).toBe(42);
});
test("external links in doc markup", () => {
    // Markdown-style, display is normal markup (not code-styled)
    expect(parseInline('see ["Well Done" **idea**](https://example.com/a_(b)) end')).toEqual(["see ", ["a", "https://example.com/a_(b)", '"Well Done" ', ["b", "idea"]], " end"]);
    expect(parseInline("[''code''](https://example.com)")).toEqual([["a", "https://example.com", ["c", "code"]]]);
    // escaped paren in URL
    expect(parseInline(String.raw`[a](https://x/a\)b)`)).toEqual([["a", "https://x/a)b", "a"]]);
    // references unchanged
    expect(parseInline("[[yield]] and [[x#core:builtins.y]]")).toEqual([["r", "yield"], " and ", ["r", "x", "core:builtins.y"]]);
    // brackets that are not links stay literal
    expect(parseInline("[1, 2] and [name=default]")).toEqual(["[1, 2] and [name=default]"]);
    expect(parseInline(String.raw`\[not a link](https://x)`)).toEqual(["[not a link](https://x)"]);
    expect(parseInline("[empty]() [space](https://x y)")).toEqual(["[empty]() [space](https://x y)"]);
    expect(parseInline("unclosed [[ref")).toEqual(["unclosed [[ref"]);
});

import { Expected, parsePartial } from "@r47onfire/nebula";
import { expect, test } from "bun:test";
import { backolonGrammar } from "../src";

const partial = (src: string): Expected[] => {
    const { cst, expected } = parsePartial(
        src,
        new URL("command:///"),
        "exprs",
        backolonGrammar,
        "exprs",
    );
    // console.log(JSON.stringify({ cst, expected }));
    return expected;
};

const has = (
    expected: Expected[],
    kind: Expected["kind"],
    what: string,
    prefix: string,
) =>
    expected.some(
        (e) =>
            e.kind === kind &&
            (e.insert ?? e.rule) === what &&
            e.prefix === prefix,
    );

test("half of a name", () => {
    expect(has(partial("pri"), "rule", "name", "pri")).toBe(true);
    expect(has(partial("(fn() one(); tw"), "rule", "name", "tw")).toBe(true);
});

test("half of a keyword", () => {
    const expected = partial("whi");
    expect(has(expected, "keyword", "while", "whi")).toBe(true);
    expect(has(expected, "rule", "name", "whi")).toBe(true);
});

test("dot goes to name and cascade", () => {
    const expected = partial("player.");
    expect(has(expected, "rule", "name", "")).toBe(true);
    expect(has(expected, "opsym", "..", ".")).toBe(true);
});

test("completion of pipe", () => {
    const expected = partial("a |");
    expect(has(expected, "opsym", "|>", "|")).toBe(true);
    expect(has(expected, "opsym", "|?>", "|")).toBe(true);
    expect(has(expected, "opsym", "|*>", "|")).toBe(true);
    expect(has(expected, "opsym", "|+>", "|")).toBe(true);
});

test("partial list", () => {
    const expected = partial("let x = [1, 2, ");
    expect(has(expected, "rule", "name", "")).toBe(true);
    expect(has(expected, "keyword", "fn", "")).toBe(true);
});

test("inside a string", () => {
    expect(has(partial('let x = "hel'), "rule", "i_body", "hel")).toBe(true);
});

test("suggestions are always correct", () => {
    // after a separator, comparison operators cannot follow: they were
    // only reachable through error repair of the unclosed collection
    const expected = partial("[a,");
    for (const op of ["<", ">", "<=", ">=", "==", "!="])
        expect(has(expected, "opsym", op, "")).toBe(false);
    expect(has(expected, "rule", "name", "")).toBe(true);
    expect(has(expected, "opsym", "]", "")).toBe(true);
});

test("error recovery doesn't break everything after it", () => {
    expect(has(partial("one(<); pri"), "rule", "name", "pri")).toBe(true);
});

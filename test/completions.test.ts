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
    expect(has(partial("pri"), "rule", "name", "pri")).toBeTrue();
    expect(has(partial("(fn() one(); tw"), "rule", "name", "tw")).toBeTrue();
});

test("half of a keyword", () => {
    const expected = partial("whi");
    expect(has(expected, "keyword", "while", "whi")).toBeTrue();
    expect(has(expected, "rule", "name", "whi")).toBeTrue();
});

test("dot goes to name and cascade", () => {
    const expected = partial("player.");
    expect(has(expected, "rule", "name", "")).toBeTrue();
    expect(has(expected, "opsym", "..", ".")).toBeTrue();
});

test("completion of pipe", () => {
    const expected = partial("a |");
    expect(has(expected, "opsym", "|>", "|")).toBeTrue();
    expect(has(expected, "opsym", "|?>", "|")).toBeTrue();
    expect(has(expected, "opsym", "|*>", "|")).toBeTrue();
    expect(has(expected, "opsym", "|+>", "|")).toBeTrue();
});

test("partial list", () => {
    const expected = partial("let x = [1, 2, ");
    expect(has(expected, "rule", "name", "")).toBeTrue();
    expect(has(expected, "keyword", "fn", "")).toBeTrue();
});

test("inside a string", () => {
    expect(has(partial('let x = "hel'), "rule", "i_body", "hel")).toBeTrue();
});

test("suggestions are always correct", () => {
    // after a separator, comparison operators cannot follow: they were
    // only reachable through error repair of the unclosed collection
    const expected = partial("[a,");
    for (const op of ["<", ">", "<=", ">=", "==", "!="])
        expect(has(expected, "opsym", op, "")).toBeFalse();
    expect(has(expected, "rule", "name", "")).toBeTrue();
    expect(has(expected, "opsym", "]", "")).toBeTrue();
});

test("error recovery doesn't break everything after it", () => {
    expect(has(partial("one(<); pri"), "rule", "name", "pri")).toBeTrue();
});

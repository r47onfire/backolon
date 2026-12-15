import { describe, expect, test } from "bun:test";
import {
    codeCellNumbers,
    insertAt,
    moveBy,
    removeAt,
    runRangeIndices,
} from "./cell-ops";

describe("cell list ops", () => {
    test("insertAt clamps and reports the index used", () => {
        const list = ["a", "c"];
        expect(insertAt(list, 1, "b")).toBe(1);
        expect(list).toEqual(["a", "b", "c"]);
        expect(insertAt(list, 99, "d")).toBe(3);
        expect(insertAt(list, -5, "z")).toBe(0);
        expect(list).toEqual(["z", "a", "b", "c", "d"]);
    });

    test("removeAt removes in range only", () => {
        const list = ["a", "b", "c"];
        expect(removeAt(list, 1)).toBe("b");
        expect(removeAt(list, 5)).toBeUndefined();
        expect(list).toEqual(["a", "c"]);
    });

    test("moveBy swaps one step and stops at the ends", () => {
        const list = ["a", "b", "c"];
        expect(moveBy(list, 1, -1)).toBe(0);
        expect(list).toEqual(["b", "a", "c"]);
        expect(moveBy(list, 0, -1)).toBe(0);
        expect(moveBy(list, 2, 1)).toBe(2);
        expect(moveBy(list, 0, 1)).toBe(1);
        expect(list).toEqual(["a", "b", "c"]);
    });

    test("codeCellNumbers skips markdown cells", () => {
        expect(codeCellNumbers(["code", "code"])).toEqual([1, 2]);
        expect(
            codeCellNumbers(["markdown", "code", "markdown", "code"]),
        ).toEqual([null, 1, null, 2]);
        expect(codeCellNumbers(["markdown"])).toEqual([null]);
        expect(codeCellNumbers([])).toEqual([]);
    });

    test("runRangeIndices is inclusive and clamped", () => {
        expect(runRangeIndices(5, 0, 4)).toEqual([0, 1, 2, 3, 4]);
        expect(runRangeIndices(5, 0, 2)).toEqual([0, 1, 2]);
        expect(runRangeIndices(5, 3, 99)).toEqual([3, 4]);
        expect(runRangeIndices(0, 0, 0)).toEqual([]);
    });
});

import { describe, expect, test } from "bun:test";
import { matchCells } from "./cell-ops";
import {
    isEditableTarget,
    isMacPlatform,
    notebookParam,
    undoRedoAction,
    type ShortcutEvent,
} from "./history";
import { cellIdentityKey, type NotebookCell } from "./nbformat";

describe("notebookParam", () => {
    test("reads ?notebook=, relative or absolute", () => {
        expect(notebookParam("?notebook=/docs/foo.bknb")).toBe(
            "/docs/foo.bknb",
        );
        expect(
            notebookParam("?notebook=https%3A%2F%2Fexample.net%2Fx.ipynb"),
        ).toBe("https://example.net/x.ipynb");
        expect(notebookParam("")).toBeNull();
        expect(notebookParam("?notebook=")).toBeNull();
        expect(notebookParam("?other=1")).toBeNull();
    });
});

describe("undoRedoAction", () => {
    const ev = (partial: Partial<ShortcutEvent>): ShortcutEvent => ({
        key: "z",
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        ...partial,
    });
    test("mac uses Cmd", () => {
        expect(undoRedoAction(ev({ metaKey: true }), true)).toBe("undo");
        expect(
            undoRedoAction(ev({ metaKey: true, shiftKey: true }), true),
        ).toBe("redo");
        expect(undoRedoAction(ev({ metaKey: true, key: "y" }), true)).toBe(
            "redo",
        );
        expect(undoRedoAction(ev({ ctrlKey: true }), true)).toBeNull();
    });
    test("elsewhere uses Ctrl", () => {
        expect(undoRedoAction(ev({ ctrlKey: true }), false)).toBe("undo");
        expect(
            undoRedoAction(ev({ ctrlKey: true, shiftKey: true }), false),
        ).toBe("redo");
        expect(undoRedoAction(ev({ ctrlKey: true, key: "Y" }), false)).toBe(
            "redo",
        );
        expect(undoRedoAction(ev({ metaKey: true }), false)).toBeNull();
    });
    test("alt or no modifier is not a shortcut", () => {
        expect(undoRedoAction(ev({}), false)).toBeNull();
        expect(
            undoRedoAction(ev({ ctrlKey: true, altKey: true }), false),
        ).toBeNull();
        expect(
            undoRedoAction(ev({ ctrlKey: true, key: "x" }), false),
        ).toBeNull();
    });
    test("platform detection", () => {
        expect(isMacPlatform("MacIntel")).toBeTrue();
        expect(isMacPlatform("iPhone")).toBeTrue();
        expect(isMacPlatform("Win32")).toBeFalse();
        expect(isMacPlatform("Linux x86_64")).toBeFalse();
    });
    test("editable targets keep their own text undo", () => {
        expect(isEditableTarget({ tagName: "TEXTAREA" })).toBeTrue();
        expect(isEditableTarget({ tagName: "INPUT" })).toBeTrue();
        expect(isEditableTarget({ isContentEditable: true })).toBeTrue();
        expect(isEditableTarget({ tagName: "DIV" })).toBeFalse();
        expect(isEditableTarget(null)).toBeFalse();
    });
});

describe("matchCells (undo/redo diff)", () => {
    test("identical notebooks reuse every cell", () => {
        expect(matchCells(["a", "b", "c"], ["a", "b", "c"])).toEqual([0, 1, 2]);
    });
    test("one edited cell recreates only that cell", () => {
        expect(matchCells(["a", "b2", "c"], ["a", "b", "c"])).toEqual([
            0,
            null,
            2,
        ]);
    });
    test("insert/delete does not shift-change the rest", () => {
        expect(matchCells(["a", "x", "b", "c"], ["a", "b", "c"])).toEqual([
            0, 2, 3,
        ]);
        expect(matchCells(["a", "c"], ["a", "b", "c"])).toEqual([0, null, 1]);
    });
    test("duplicates match in order", () => {
        expect(matchCells(["a", "a"], ["a"])).toEqual([0]);
        expect(matchCells(["a"], ["a", "a"])).toEqual([0, null]);
    });
    test("empty sides", () => {
        expect(matchCells([], ["a"])).toEqual([null]);
        expect(matchCells(["a"], [])).toEqual([]);
    });
});

describe("cellIdentityKey", () => {
    const code = (count: number, resultCount: number): NotebookCell => ({
        cell_type: "code",
        execution_count: count,
        source: ["1 + 1"],
        outputs: [
            {
                output_type: "execute_result",
                execution_count: resultCount,
                data: { "text/plain": ["2"] },
            },
        ],
    });
    test("execution counts are positional, not identity", () => {
        expect(cellIdentityKey(code(1, 1))).toBe(cellIdentityKey(code(3, 3)));
    });
    test("source, outputs, and type are identity", () => {
        const other: NotebookCell = {
            cell_type: "code",
            execution_count: 1,
            source: ["1 + 2"],
            outputs: [],
        };
        expect(cellIdentityKey(code(1, 1))).not.toBe(cellIdentityKey(other));
        expect(
            cellIdentityKey({ cell_type: "markdown", source: ["1 + 1"] }),
        ).not.toBe(cellIdentityKey(code(1, 1)));
    });
});

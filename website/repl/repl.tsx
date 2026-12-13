import { last } from "lib0/array";
import { StackEntryKind } from "../../src";
import { addCell, cells, notebook } from "./cells";
import { initializeModule, sources } from "./kernel";
import { globalPreferences, updatePreferences } from "./preferences";
import {
    loadFromHash,
    makeExportButton,
    makeImportButton,
    saveToHash,
} from "./sharing";

const defaultSource = [
    `## Welcome to the Backolon REPL!`,
    `## Enter adds a line; Ctrl+Enter runs a cell.`,
    `let greet = fn(name) "Hello, \\(name)!"`,
    `input "Your name: " |> greet it |> print it`,
].join("\n");

const exportButton = makeExportButton(() => cells);
const importButton = makeImportButton({
    isDefault: () =>
        cells.length === 1 &&
        cells[0]!.input.value === defaultSource &&
        cells[0]!.outputs.length === 0,
    replaceSession: (imported) => {
        notebook.replaceChildren();
        cells.length = 0;
        sources.clear();
        initializeModule();
        for (const cell of imported) addCell(cell.source.join(""), false, cell);
        saveToHash(cells);
    },
});
const verbositySlider = (
    <input
        type="range"
        min={StackEntryKind.SYNTAX}
        max={StackEntryKind.CONTROL_FLOW}
        step="1"
        value={String(globalPreferences.errorVerbosity)}
        title="Traceback verbosity"
    />
) as HTMLInputElement;
verbositySlider.addEventListener("input", () => {
    updatePreferences((p) => {
        p.errorVerbosity = Number(verbositySlider.value);
        return p;
    });
});
notebook.before(
    <div class="notebook-toolbar">
        {exportButton}
        {importButton}
        <label class="verbosity-label">
            Traceback verbosity: {verbositySlider}
        </label>
    </div>,
);

const shared = loadFromHash();
if (shared?.length) {
    for (const cell of shared) addCell(cell.source.join(""), false, cell);
    last(cells)?.input.focus?.();
} else {
    addCell(defaultSource);
}

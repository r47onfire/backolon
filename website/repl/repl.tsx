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
const verbositySelect = (
    <select title="Traceback verbosity">
        {Object.values(StackEntryKind)
            .filter((kind): kind is StackEntryKind => typeof kind === "number")
            .map((kind) => (
                <option
                    value={String(kind)}
                    selected={kind === globalPreferences.errorVerbosity}
                >
                    ({kind}) up to{" "}
                    {StackEntryKind[kind].toLowerCase().replaceAll("_", " ")}
                </option>
            ))}
    </select>
) as HTMLSelectElement;
verbositySelect.addEventListener("change", () => {
    updatePreferences((p) => {
        p.errorVerbosity = Number(verbositySelect.value);
        return p;
    });
});
notebook.before(
    <div class="notebook-toolbar">
        {exportButton}
        {importButton}
        <label class="verbosity-label">
            Traceback verbosity:{" "}
            <span class="select-wrap">{verbositySelect}</span>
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

import { last } from "lib0/array";
import { StackEntryKind } from "../../src";
import {
    addCell,
    anyRunning,
    CELLS,
    clearNotebook,
    currentCell,
    deleteCell,
    insertCell,
    interruptRunning,
    notebook,
    notebookStateChange,
    runAllCells,
} from "./cells";
import { IconButton } from "./icons";
import { initializeModule, sources } from "./kernel";
import { globalPreferences, updatePreferences } from "./preferences";
import { makeReturnToTop } from "./return-to-top";
import {
    loadFromHash,
    makeImportButton,
    saveNotebook,
    saveToHash,
} from "./sharing";

const defaultSource = [
    `## Welcome to the Backolon REPL!`,
    `## Enter adds a line; Ctrl+Enter runs a cell.`,
    `let greet = fn(name) "Hello, \\(name)!"`,
    `input "Your name: " |> greet it |> print it`,
].join("\n");

const isDefaultSession = () =>
    CELLS.length === 1 &&
    CELLS[0]!.input.value === defaultSource &&
    CELLS[0]!.outputs.length === 0;

// Cell clipboard: the system clipboard when available (cell source as
// plain text), with an in-page fallback for when it is not (permissions,
// non-secure context). Paste inserts a new cell below the current one.
let fallbackClipboard = "";
const copyCurrentCell = async (): Promise<boolean> => {
    const entry = currentCell();
    if (!entry) return false;
    fallbackClipboard = entry.input.value;
    try {
        await navigator.clipboard.writeText(fallbackClipboard);
    } catch {
        // fallbackClipboard already holds it for paste
    }
    return true;
};
const pasteCell = async () => {
    let text = fallbackClipboard;
    try {
        text = (await navigator.clipboard.readText()) || text;
    } catch {
        // use the fallback
    }
    if (!text) return;
    const entry = currentCell();
    insertCell(entry ? CELLS.indexOf(entry) + 1 : CELLS.length, text);
    saveToHash(CELLS);
};

const resetWorkspace = () => {
    if (
        !isDefaultSession() &&
        !confirm(
            "Reset the workspace? This clears all cells and the environment.",
        )
    )
        return;
    interruptRunning();
    clearNotebook();
    sources.clear();
    initializeModule();
    addCell(defaultSource);
    saveToHash(CELLS);
};

const importButton = makeImportButton({
    isDefault: isDefaultSession,
    replaceSession: (imported) => {
        clearNotebook();
        sources.clear();
        initializeModule();
        for (const cell of imported) addCell(cell.source.join(""), false, cell);
        saveToHash(CELLS);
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

// Global toolbar, Jupyter order: Save, Add cell, Cut, Copy, Paste,
// Run cell, Interrupt, Reset workspace, Run all cells -- then Import
// and the traceback verbosity select. Sticky via .notebook-toolbar.
const saveButton = (
    <IconButton
        icon="save"
        title="Save notebook (.bknb download + URL hash) (Ctrl+S)"
        onClick={() => saveNotebook(CELLS)}
    />
);
const addButton = (
    <IconButton
        icon="add"
        title="Add cell below current"
        onClick={() => {
            const entry = currentCell();
            insertCell(entry ? CELLS.indexOf(entry) + 1 : CELLS.length);
            saveToHash(CELLS);
        }}
    />
);
const cutButton = (
    <IconButton
        icon="cut"
        title="Cut current cell"
        onClick={async () => {
            const entry = currentCell();
            if (entry && (await copyCurrentCell())) {
                deleteCell(entry);
                saveToHash(CELLS);
            }
        }}
    />
);
const copyButton = (
    <IconButton
        icon="copy"
        title="Copy current cell"
        onClick={copyCurrentCell}
    />
);
const pasteButton = (
    <IconButton
        icon="paste"
        title="Paste cell below current"
        onClick={pasteCell}
    />
);
const runButton = (
    <IconButton
        icon="run"
        title="Run current cell (Ctrl+Enter)"
        onClick={() => currentCell()?.run()}
    />
) as HTMLButtonElement;
const interruptButton = (
    <IconButton
        icon="stop"
        title="Interrupt running code (Ctrl+C)"
        onClick={interruptRunning}
    />
) as HTMLButtonElement;
const resetButton = (
    <IconButton icon="reset" title="Reset workspace" onClick={resetWorkspace} />
);
const runAllButton = (
    <IconButton
        icon="runAll"
        title="Run all cells (stops on error)"
        onClick={runAllCells}
    />
) as HTMLButtonElement;

const refreshToolbar = () => {
    const running = anyRunning();
    runButton.disabled = running;
    runAllButton.disabled = running;
    interruptButton.disabled = !running;
};
notebookStateChange.add(refreshToolbar);
refreshToolbar();

notebook.before(
    <div class="notebook-toolbar">
        {saveButton}
        {addButton}
        {cutButton}
        {copyButton}
        {pasteButton}
        {runButton}
        {interruptButton}
        {resetButton}
        {runAllButton}
        {importButton}
        <label class="verbosity-label">
            Traceback verbosity:{" "}
            <span class="select-wrap">{verbositySelect}</span>
        </label>
    </div>,
);
document.body.append(makeReturnToTop());

window.addEventListener("keydown", (event) => {
    if (event.ctrlKey && event.key === "s") {
        event.preventDefault();
        saveNotebook(CELLS);
    }
});

const shared = loadFromHash();
if (shared?.length) {
    for (const cell of shared) addCell(cell.source.join(""), false, cell);
    last(CELLS)?.input.focus?.();
} else {
    addCell(defaultSource);
}
refreshToolbar();

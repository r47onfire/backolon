import { StackEntryKind } from "../../src";
import {
    addCell,
    anyRunning,
    CELLS,
    clearNotebook,
    currentCell,
    deleteCell,
    focusCell,
    insertCell,
    interruptRunning,
    notebook,
    notebookStateChange,
    restartKernelKeepingCells,
    restoreNotebook,
    runAllCells,
} from "./cells";
import {
    isEditableTarget,
    isMacPlatform,
    notebookParam,
    undoRedoAction,
} from "./history";
import { IconButton } from "./icons";
import { resetKernel, sources } from "./kernel";
import { splitLines, type NotebookCell } from "./nbformat";
import { globalPreferences, updatePreferences } from "./preferences";
import { ReturnToTop } from "./return-to-top";
import {
    ExportButton,
    fetchNotebook,
    flushHashHistory,
    ImportButton,
    initHashHistory,
    loadFromHash,
    noteHashRestored,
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

const copyCurrentCell = async (): Promise<boolean> => {
    const entry = currentCell();
    if (!entry) return false;
    try {
        await navigator.clipboard.writeText(entry.input.value);
        return true;
    } catch {
        return false;
    }
};
const pasteCell = async () => {
    let text: string;
    try {
        text = await navigator.clipboard.readText();
    } catch {
        text = `## Failed to read from clipboard, check your browser settings?`;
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
    resetKernel();
    addCell(defaultSource);
    saveToHash(CELLS);
};

let restartingKernel = false;
const restartKernel = async () => {
    if (restartingKernel) return;
    if (
        !confirm(
            (anyRunning()
                ? "A cell is running. Interrupt it and restart the kernel?\n\n"
                : "") +
                "Cells and outputs will be kept; all variables will be cleared.",
        )
    )
        return;
    restartingKernel = true;
    refreshToolbar();
    try {
        await restartKernelKeepingCells();
    } finally {
        restartingKernel = false;
        refreshToolbar();
    }
};

const importButton = (
    <ImportButton
        isDefault={isDefaultSession}
        replaceSession={(imported) => {
            clearNotebook();
            sources.clear();
            resetKernel();
            for (const cell of imported)
                addCell(cell.source.join(""), false, cell);
            saveToHash(CELLS);
        }}
    />
);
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

// Global toolbar: Import, Export, then Jupyter order: Save, Add cell,
// Cut, Copy, Paste, Run cell, Interrupt, Restart kernel, Reset
// workspace, Run all cells -- then the traceback verbosity select.
// Sticky via .notebook-toolbar.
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
const addMarkdownButton = (
    <IconButton
        icon="markdown"
        title="Add markdown cell below current"
        onClick={() => {
            const entry = currentCell();
            insertCell(
                entry ? CELLS.indexOf(entry) + 1 : CELLS.length,
                "",
                true,
                undefined,
                "markdown",
            );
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
const interruptButton = (
    <IconButton
        icon="stop"
        title="Interrupt running code (Ctrl+C)"
        onClick={interruptRunning}
    />
) as HTMLButtonElement;
const restartKernelButton = (
    <IconButton
        icon="restartKernel"
        title="Restart kernel (clear environment, keep cells and outputs)"
        onClick={restartKernel}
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
    runAllButton.disabled = running;
    interruptButton.disabled = !running;
    restartKernelButton.disabled = restartingKernel;
};
notebookStateChange.add(refreshToolbar);

notebook.before(
    <div class="notebook-toolbar">
        {importButton}
        <ExportButton getCells={() => CELLS} />
        {saveButton}
        {addButton}
        {addMarkdownButton}
        {cutButton}
        {copyButton}
        {pasteButton}
        {interruptButton}
        {restartKernelButton}
        {resetButton}
        {runAllButton}
        <label class="verbosity-label">
            Traceback verbosity:{" "}
            <span class="select-wrap">{verbositySelect}</span>
        </label>
    </div>,
);
document.body.append(<ReturnToTop />);

const mac = isMacPlatform(
    (navigator as any).userAgentData?.platform ?? navigator.platform ?? "",
);
window.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "s") {
        event.preventDefault();
        saveNotebook(CELLS);
        return;
    }
    // Notebook undo/redo is browser history. Inside a cell editor,
    // Cmd/Ctrl+Z stays the editor's text undo; outside one (toolbar,
    // rendered markdown, cell chrome) it walks notebook history.
    const action = undoRedoAction(event, mac);
    if (!action || isEditableTarget(event.target)) return;
    event.preventDefault();
    flushHashHistory();
    if (action === "undo") history.back();
    else history.forward();
});

// Back/forward: restore the notebook state in the hash. Unchanged
// cells keep their live output; only changed cells come back as
// saved output (see restoreNotebook).
window.addEventListener("hashchange", () => {
    const restored = loadFromHash();
    if (!restored?.length) return;
    noteHashRestored();
    restoreNotebook(restored);
});

const loadCells = (cells: NotebookCell[]) => {
    for (const cell of cells) addCell(cell.source.join(""), false, cell);
    // a loaded notebook opens at the top, first cell focused --
    // focusing the last cell scrolled docs notebooks to the bottom
    if (CELLS[0]) focusCell(CELLS[0], { preventScroll: true });
    window.scrollTo(0, 0);
    initHashHistory(CELLS);
    refreshToolbar();
};

const fromHash = loadFromHash();
const notebookUrl = notebookParam(location.search);
if (fromHash?.length) {
    loadCells(fromHash);
} else if (notebookUrl) {
    const loadingSource = `## Loading notebook from ${notebookUrl} ...`;
    const loading = addCell(loadingSource, false, {
        cell_type: "markdown",
        source: splitLines(loadingSource),
    });
    fetchNotebook(notebookUrl)
        .then((cells) => {
            // do not clobber edits made while it was loading
            if (CELLS.length !== 1 || CELLS[0] !== loading) return;
            clearNotebook();
            loadCells(cells);
        })
        .catch((error) => {
            if (CELLS.length !== 1 || CELLS[0] !== loading) return;
            clearNotebook();
            const errorSource = `# Could not load notebook\n\n\`${notebookUrl}\`: ${String(error?.message ?? error)}`;
            addCell(errorSource, false, {
                cell_type: "markdown",
                source: splitLines(errorSource),
            });
            addCell(defaultSource, false);
            if (CELLS[0]) focusCell(CELLS[0], { preventScroll: true });
            window.scrollTo(0, 0);
            initHashHistory(CELLS);
            refreshToolbar();
            console.error(error);
        });
} else {
    addCell(defaultSource);
    initHashHistory(CELLS);
    refreshToolbar();
}

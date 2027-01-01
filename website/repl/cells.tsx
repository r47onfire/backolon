import { SingleEvent } from "@r47onfire/game-math";
import codeInput from "@webcoder49/code-input";
import Indent from "@webcoder49/code-input/plugins/indent.mjs";
import { last } from "lib0/array";
import { get } from "vanilla";
import { highlightLinesToHTML, KeyboardInterrupt } from "../../src";
import {
    codeCellNumbers,
    insertAt,
    matchCells,
    moveBy,
    removeAt,
    runRangeIndices,
} from "./cell-ops";
import { errorOutput, ErrorView } from "./errors";
import { IconButton } from "./icons";
import {
    inArray,
    kernelHooks,
    outArray,
    replModule,
    resetKernel,
    reprValue,
    vm,
} from "./kernel";
import { notebookTitle, renderMarkdown } from "./markdown";
import {
    cellIdentityKey,
    RICH_ERROR_MIME,
    serializeNotebook,
    splitLines,
    type CellOutput,
    type CellType,
    type NotebookCell,
} from "./nbformat";
import { highlightMarkdownSource } from "./prism_shim";
import { saveToHash } from "./sharing";

const t = (name: string, highlight: (code: string) => string) =>
    codeInput.registerTemplate(
        name,
        new codeInput.Template(
            (codeElement: HTMLElement) => {
                codeElement.innerHTML = highlight(
                    // Why the hell does code-input-js append a newline??
                    (codeElement.textContent ?? "").replace(/\n$/, ""),
                );
            },
            false,
            true,
            false,
            [
                // blank out the instructions so the calculated height is 0
                new Indent(true, 4, undefined, true, {
                    tabForIndentation: "",
                    tabForNavigation: "",
                }),
            ],
        ),
    );
t("backolon", (text) => highlightLinesToHTML(text, replModule.grammar));
t("markdown", highlightMarkdownSource);

export const notebook = get("#notebook")!;

let currentOutputHTML: HTMLElement | undefined;
/** Structured outputs of the cell currently running, for serialization. */
let currentOutputList: CellOutput[] | undefined;
/** Cancels the inline input currently waiting, if any (Stop / ^C). */
let cancelCurrentInput: (() => void) | undefined;

export const appendOutput = (text: string, className: string) => {
    if (!currentOutputHTML) return;
    currentOutputHTML.append(<pre class={className}>{text}</pre>);
    currentOutputList?.push({
        output_type: "stream",
        name: className === "stdin" ? "stdin" : "stdout",
        text: splitLines(text),
    });
};

/** Consecutive streams share one <pre> */
const renderOutputs = (outputs: CellOutput[]): HTMLElement[] => {
    const rendered: HTMLElement[] = [];
    let streamPre: HTMLElement | undefined;
    for (const output of outputs) {
        if (output.output_type === "stream") {
            if (!streamPre) {
                streamPre = <pre />;
                rendered.push(streamPre);
            }
            streamPre.append(
                <span class={output.name}>{output.text.join("")}</span>,
            );
        } else {
            streamPre = undefined;
            rendered.push(renderOutput(output));
        }
    }
    return rendered;
};

const renderOutput = (output: CellOutput): HTMLElement => {
    switch (output.output_type) {
        case "stream":
            // is this case necessary anymore?
            return <pre class={output.name}>{output.text.join("")}</pre>;
        case "execute_result":
            return (
                <pre class="result">
                    {"=> "}
                    {output.data["text/plain"].join("")}
                    {"\n"}
                </pre>
            );
        case "error": {
            const rich = output.data?.[RICH_ERROR_MIME];
            if (rich) return <ErrorView error={rich} />;
            return (
                <div class="error">
                    <span class="error-name">{output.ename}</span>:{" "}
                    {output.evalue}
                    {output.traceback.length > 0 ? (
                        <pre class="traceback-text">
                            {output.traceback.join("")}
                        </pre>
                    ) : (
                        ""
                    )}
                </div>
            );
        }
    }
};

/** Ask for input inline in the current cell's output. */
export const inlineInput = (label: string): Promise<string | null> => {
    return new Promise((resolve, reject) => {
        // a textarea, not an input: Shift+Enter must be able to add lines
        const field = (
            <textarea
                class="inline-input-field"
                rows="1"
                placeholder="Shift+Enter for multiple lines"
            ></textarea>
        ) as HTMLTextAreaElement;
        let done = false;
        const freeze = (answer: string) => {
            currentOutputList?.push(
                {
                    output_type: "stream",
                    name: "stdout",
                    text: splitLines(label),
                },
                {
                    output_type: "stream",
                    name: "stdin",
                    text: splitLines(answer + "\n"),
                },
            );
            row.replaceWith(
                <pre>
                    <span class="stdout">{label}</span>
                    <span class="stdin">
                        {answer}
                        {"\n"}
                    </span>
                </pre>,
            );
        };
        const finish = () => {
            if (done) return;
            done = true;
            cancelCurrentInput = undefined;
            freeze(field.value);
            resolve(field.value);
        };
        const interrupt = () => {
            if (done) return;
            done = true;
            cancelCurrentInput = undefined;
            freeze(field.value + "^C");
            reject(new KeyboardInterrupt());
        };
        const eof = () => {
            if (done) return;
            done = true;
            cancelCurrentInput = undefined;
            freeze(field.value + "^D");
            resolve(null);
        };
        cancelCurrentInput = interrupt;
        field.addEventListener("input", () => {
            field.style.height = "auto";
            field.style.height = field.scrollHeight + "px";
        });
        field.addEventListener("keydown", (event) => {
            const e = event as KeyboardEvent;
            if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                finish();
            } else if (e.ctrlKey && e.key === "c") {
                e.preventDefault();
                interrupt();
            } else if (e.ctrlKey && e.key === "d") {
                e.preventDefault();
                eof();
            }
        });
        const row = (
            <div class="inline-input">
                <span class="stdout">{label}</span>
                {field}
                <IconButton
                    icon="submit"
                    title="Submit input (Enter)"
                    onClick={finish}
                />
            </div>
        );
        currentOutputHTML?.append(row);
        field.focus();
    });
};

// The kernel's print/input hooks write into the running cell's output.
kernelHooks.appendOutput = appendOutput;
kernelHooks.inlineInput = inlineInput;

export interface CellEntry {
    element: HTMLElement;
    cellType: CellType;
    /** Code editor, or the markdown source editor when markdown. */
    input: HTMLTextAreaElement;
    /** Rendered markdown view (markdown cells, when not editing). */
    rendered: HTMLElement;
    editing: boolean;
    output: HTMLElement;
    outputs: CellOutput[];
    executionCount: number | null;
    /** Source/result of the last run, for rebuilding In/Out on renumber. */
    lastSource: string | null;
    lastResult: unknown;
    running: boolean;
    requestStop: (() => void) | undefined;
    run: (options?: { appendFresh?: boolean }) => Promise<boolean>;
    toggleButton: HTMLButtonElement;
    makeEditor: (type: CellType, value: string) => HTMLTextAreaElement;
}

export const CELLS: CellEntry[] = [];

/** The focused (or last-focused) cell: target of the global toolbar. */
let current: CellEntry | undefined;
export const currentCell = (): CellEntry | undefined =>
    current && CELLS.includes(current) ? current : last(CELLS);

/** Notified when running/current state changes (toolbar enablement). */
export const notebookStateChange = new SingleEvent<void>();
export const anyRunning = () => CELLS.some((cell) => cell.running);

/**
 * Cell numbers are positions (In.1 is the first cell), so a structural change
 * renumbers everything after it. In/Out are rebuilt to match: In.N/Out.N always
 * refer to the Nth cell's last run, and a cell that has never run leaves its
 * slots empty.
 */
const defaultTitle = document.title;
/** First markdown <h1> names the tab, so docs notebooks title themselves. */
export const updateNotebookTitle = () => {
    document.title = notebookTitle(CELLS) ?? defaultTitle;
};

const renumberCells = () => {
    inArray.length = 1;
    outArray.length = 1;
    const numbers = codeCellNumbers(CELLS.map((entry) => entry.cellType));
    CELLS.forEach((entry, index) => {
        const number = numbers[index]!;
        entry.element.querySelector(".cell-number")!.textContent =
            number === null ? "Markdown" : `In.${number}`;
        if (number !== null && entry.executionCount !== null) {
            entry.executionCount = number;
            inArray[number] = entry.lastSource;
            outArray[number] = entry.lastResult;
        }
    });
    updateNotebookTitle();
};

export const focusCell = (entry: CellEntry, options?: FocusOptions) => {
    current = entry;
    if (entry.cellType === "markdown" && !entry.editing)
        entry.rendered.focus?.(options);
    else entry.input.focus?.(options);
    notebookStateChange.fire();
};

/** Show editor or rendered prose, per cell type and editing state. */
const refreshCellView = (entry: CellEntry) => {
    const markdown = entry.cellType === "markdown";
    entry.element.classList.toggle("markdown-cell", markdown);
    entry.input.classList.toggle("hidden", markdown && !entry.editing);
    entry.rendered.classList.toggle("hidden", !markdown || entry.editing);
    entry.output.classList.toggle("hidden", markdown);
    if (markdown && !entry.editing)
        entry.rendered.innerHTML =
            renderMarkdown(entry.input.value) ||
            '<p class="markdown-empty">(empty markdown cell)</p>';
    // toggle icon shows what the cell would become
    const fresh = (
        <IconButton
            icon={markdown ? "code" : "markdown"}
            title={
                markdown ? "Convert to code cell" : "Convert to markdown cell"
            }
            onClick={() => setCellType(entry, markdown ? "code" : "markdown")}
        />
    ) as HTMLButtonElement;
    entry.toggleButton.replaceWith(fresh);
    entry.toggleButton = fresh;
};

const editMarkdown = (entry: CellEntry) => {
    if (entry.cellType !== "markdown") return;
    entry.editing = true;
    refreshCellView(entry);
    focusCell(entry);
};

/** Convert a cell between code and markdown, keeping its source. */
export const setCellType = (entry: CellEntry, type: CellType) => {
    if (entry.cellType === type || entry.running) return;
    const editor = entry.makeEditor(type, entry.input.value);
    entry.input.replaceWith(editor);
    entry.input = editor;
    entry.cellType = type;
    entry.editing = type === "markdown";
    entry.outputs = [];
    entry.output.replaceChildren();
    entry.executionCount = null;
    entry.lastSource = null;
    entry.lastResult = undefined;
    refreshCellView(entry);
    renumberCells();
    saveToHash(CELLS);
    focusCell(entry);
};

export const insertCell = (
    index: number,
    source = "",
    focus = true,
    saved?: NotebookCell,
    cellType: CellType = saved?.cell_type ?? "code",
): CellEntry => {
    const makeEditor = (type: CellType, value: string) => {
        const editor = (
            type === "markdown" ? (
                <code-input
                    class="markdown-input code-input_autogrow_height code-input_wrap"
                    template="markdown"
                    placeholder="Type markdown here; Ctrl+Enter renders it"
                ></code-input>
            ) : (
                <code-input
                    class="code-input_autogrow_height code-input_wrap"
                    template="backolon"
                    placeholder="Type Backolon here; Ctrl+Enter runs it"
                ></code-input>
            )
        ) as HTMLTextAreaElement;
        editor.value = value;
        editor.addEventListener("input", () => {
            saveToHash(CELLS, true);
            updateNotebookTitle();
        });
        return editor;
    };
    const rendered = (
        <div
            class="markdown-rendered"
            tabindex="0"
            title="Double-click to edit"
        />
    ) as HTMLElement;
    const output = <div class="cell-output" />;
    const runButton = (
        <IconButton
            icon="run"
            title="Run cell (Ctrl+Enter)"
            onClick={() => entry.run()}
        />
    ) as HTMLButtonElement;
    const toggleButton = (<span />) as HTMLButtonElement; // Will be replaced later

    const entry: CellEntry = {
        element: undefined as unknown as HTMLElement,
        cellType,
        input: makeEditor(cellType, source),
        rendered,
        // imported/saved markdown arrives rendered, Jupyter-style;
        // a fresh markdown cell starts in edit mode
        editing: cellType === "markdown" && !saved,
        output,
        outputs: saved?.cell_type === "code" ? saved.outputs : [],
        executionCount:
            saved?.cell_type === "code" ? saved.execution_count : null,
        lastSource: saved && cellType === "code" ? source : null,
        lastResult: undefined,
        running: false,
        requestStop: undefined,
        run: async () => false,
        toggleButton: undefined as unknown as HTMLButtonElement,
        makeEditor,
    };

    const perCellToolbar = (
        <span class="cell-actions">
            {toggleButton}
            <IconButton
                icon="duplicate"
                title="Duplicate cell"
                onClick={() => duplicateCell(entry)}
            />
            <IconButton
                icon="moveUp"
                title="Move cell up"
                onClick={() => moveCell(entry, -1)}
            />
            <IconButton
                icon="moveDown"
                title="Move cell down"
                onClick={() => moveCell(entry, 1)}
            />
            <IconButton
                icon="addAbove"
                title="Add cell above"
                onClick={() => {
                    insertCell(CELLS.indexOf(entry));
                    saveToHash(CELLS);
                }}
            />
            <IconButton
                icon="addBelow"
                title="Add cell below"
                onClick={() => {
                    insertCell(CELLS.indexOf(entry) + 1);
                    saveToHash(CELLS);
                }}
            />
            <IconButton
                icon="trash"
                title="Delete cell"
                onClick={() => deleteCell(entry)}
            />
            <IconButton
                icon="runBefore"
                title="Run all cells before and including this cell (stops on error)"
                onClick={() => runRange(0, CELLS.indexOf(entry))}
            />
            <IconButton
                icon="runAfter"
                title="Run this cell and everything after it (stops on error)"
                onClick={() => runRange(CELLS.indexOf(entry), CELLS.length - 1)}
            />
        </span>
    );
    const cell = (
        <section class="cell">
            <div class="cell-toolbar">
                <span class="cell-number" />
                <span class="spacer" />
                {perCellToolbar}
                {runButton}
            </div>
            {entry.input}
            {rendered}
            {output}
        </section>
    ) as HTMLElement;
    entry.element = cell;
    entry.toggleButton = toggleButton;
    entry.makeEditor = makeEditor;

    const at = insertAt(CELLS, index, entry);
    const next = CELLS[at + 1];
    if (next) notebook.insertBefore(cell, next.element);
    else notebook.append(cell);
    // Refresh only once connected: before that, code-input has no
    // internal textarea and its value getter falls back to innerHTML,
    // so the source reads back HTML-serialized (`|>` as `|&gt;`) and
    // the markdown renderer then winds up double-escaping it.
    refreshCellView(entry);
    renumberCells();
    if (entry.outputs.length > 0) {
        output.append(
            <div class="saved-output-note">saved output</div>,
            ...renderOutputs(entry.outputs),
        );
    }
    if (focus) focusCell(entry);
    else if (!current) current = entry;
    cell.addEventListener("focusin", () => {
        current = entry;
        notebookStateChange.fire();
    });
    cell.addEventListener("click", () => {
        current = entry;
        notebookStateChange.fire();
    });
    rendered.addEventListener("dblclick", () => editMarkdown(entry));
    rendered.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !event.ctrlKey) {
            event.preventDefault();
            editMarkdown(entry);
        }
    });

    entry.run = async (options) => {
        if (entry.running) return false;
        current = entry;
        if (entry.cellType === "markdown") {
            // running a markdown cell renders it, Jupyter-style
            entry.editing = false;
            refreshCellView(entry);
            updateNotebookTitle();
            notebookStateChange.fire();
            if (options?.appendFresh !== false && last(CELLS) === entry)
                addCell();
            saveToHash(CELLS);
            return true;
        }
        entry.running = true;
        const number = codeCellNumbers(CELLS.map((c) => c.cellType))[
            CELLS.indexOf(entry)
        ]!;
        const text: string = entry.input.value;
        output.replaceChildren();
        entry.outputs = [];
        entry.executionCount = number;
        entry.lastSource = text;
        renumberCells();
        notebookStateChange.fire();

        let stop = false;
        const requestStop = () => {
            stop = true;
            // if parked on an input box, cancel it now: shouldStop alone
            // would only be noticed after the input is submitted
            cancelCurrentInput?.();
        };
        const stopButton = (
            <IconButton
                icon="stop"
                title="Interrupt running code (Ctrl+C)"
                onClick={requestStop}
            />
        );
        entry.requestStop = requestStop;
        // Global ^C handler (but also don't intercept copy on windows)
        const ctrlC = (event: KeyboardEvent) => {
            if (
                event.ctrlKey &&
                event.key === "c" &&
                !event.shiftKey &&
                !window.getSelection()?.toString()
            ) {
                event.preventDefault();
                requestStop();
            }
        };
        window.addEventListener("keydown", ctrlC);
        runButton.replaceWith(stopButton);

        currentOutputHTML = output;
        currentOutputList = entry.outputs;
        const url = new URL(`repl:cell-${number}`);
        // local copy, so if the kernel gets reset mid-execution then this won't muddle
        // up the new kernel's arrays
        const runVm = vm;
        const runIn = inArray;
        const runOut = outArray;
        runIn[number] = text;
        let succeeded = true;
        try {
            const result = await runVm.evalText(
                replModule,
                url,
                text,
                () => stop,
            );
            entry.lastResult = result;
            runOut[number] = result;
            if (result !== undefined) {
                const shown = await reprValue(result);
                appendOutput(`=> ${shown}\n`, "result");
                // appendOutput recorded a stream; a result is its own type
                entry.outputs[entry.outputs.length - 1] = {
                    output_type: "execute_result",
                    execution_count: number,
                    data: { "text/plain": splitLines(shown) },
                };
            }
        } catch (error) {
            succeeded = false;
            const recorded = errorOutput(runVm, error);
            entry.outputs.push(recorded);
            output.append(
                recorded.output_type === "error" &&
                    recorded.data?.[RICH_ERROR_MIME] ? (
                    <ErrorView error={recorded.data[RICH_ERROR_MIME]} />
                ) : (
                    <div class="error">
                        <span class="error-name">Error</span>:{" "}
                        {String((error as any)?.stack ?? error)}
                    </div>
                ),
            );
            console.log({ error });
        } finally {
            window.removeEventListener("keydown", ctrlC);
            currentOutputHTML =
                currentOutputList =
                entry.requestStop =
                    undefined;
            stopButton.replaceWith(runButton);
            entry.running = false;
            notebookStateChange.fire();
        }
        // running the last cell appends a fresh one, notebook-style
        if (options?.appendFresh !== false && last(CELLS) === entry) addCell();
        saveToHash(CELLS);
        return succeeded;
    };
    // capture phase: code-input's own keydown handler on the textarea
    // would otherwise insert the newline before this runs, so running a
    // cell with the cursor mid-line would edit the source first
    cell.addEventListener(
        "keydown",
        (event) => {
            if (event.key === "Enter" && event.ctrlKey) {
                event.preventDefault();
                event.stopPropagation();
                entry.run();
            } else if (
                event.key === "Escape" &&
                entry.cellType === "markdown" &&
                entry.editing
            ) {
                event.preventDefault();
                entry.run();
            }
        },
        true,
    );
    return entry;
};

export const addCell = (
    source = "",
    focus = true,
    saved?: NotebookCell,
    cellType?: CellType,
) => insertCell(CELLS.length, source, focus, saved, cellType);

/**
 * Delete a cell. The notebook always keeps at least one cell: deleting the only
 * cell clears it instead.
 */
export const deleteCell = (entry: CellEntry) => {
    const index = CELLS.indexOf(entry);
    if (index < 0 || entry.running) return;
    if (CELLS.length === 1) {
        entry.input.value = "";
        entry.output.replaceChildren();
        entry.outputs = [];
        entry.executionCount = null;
        entry.lastSource = null;
        entry.lastResult = undefined;
        entry.editing = entry.cellType === "markdown";
        refreshCellView(entry);
        renumberCells();
        saveToHash(CELLS);
        focusCell(entry);
        return;
    }
    removeAt(CELLS, index);
    entry.element.remove();
    renumberCells();
    saveToHash(CELLS);
    focusCell(CELLS[Math.min(index, CELLS.length - 1)]!);
};

export const duplicateCell = (entry: CellEntry): CellEntry => {
    const copy = insertCell(
        CELLS.indexOf(entry) + 1,
        entry.input.value,
        true,
        entry.cellType === "markdown"
            ? {
                  cell_type: "markdown",
                  source: splitLines(entry.input.value),
              }
            : {
                  cell_type: "code",
                  execution_count: entry.executionCount,
                  source: splitLines(entry.input.value),
                  // deep copy, so running one copy does not mutate the other
                  outputs: JSON.parse(JSON.stringify(entry.outputs)),
              },
    );
    saveToHash(CELLS);
    return copy;
};

export const moveCell = (entry: CellEntry, direction: -1 | 1) => {
    const index = CELLS.indexOf(entry);
    const target = moveBy(CELLS, index, direction);
    if (target === index) return;
    const next = CELLS[target + 1];
    if (next) notebook.insertBefore(entry.element, next.element);
    else notebook.append(entry.element);
    renumberCells();
    saveToHash(CELLS);
    // moving a focused node drops focus; put it back
    focusCell(entry);
};

/** Remove every cell (import / reset); caller adds fresh ones. */
export const clearNotebook = () => {
    notebook.replaceChildren();
    CELLS.length = 0;
    current = undefined;
    inArray.length = 1;
    outArray.length = 1;
    updateNotebookTitle();
    notebookStateChange.fire();
};

let rangeRunning = false;
/**
 * Run cells from..to (inclusive) in order, sequentially. Stops at the first
 * error (including an interrupt) rather than running on into cells that depend
 * on the failed one.
 */
export const runRange = async (from: number, to: number) => {
    if (rangeRunning || anyRunning()) return;
    rangeRunning = true;
    notebookStateChange.fire();
    try {
        const indices = runRangeIndices(CELLS.length, from, to);
        let lastRun: CellEntry | undefined;
        for (const index of indices) {
            lastRun = CELLS[index]!;
            const succeeded = await lastRun.run({ appendFresh: false });
            if (!succeeded) break;
        }
        // notebook flow: a fresh cell after a non-empty final cell
        if (
            lastRun &&
            last(CELLS) === lastRun &&
            lastRun.input.value.trim() !== ""
        ) {
            addCell();
            saveToHash(CELLS);
        }
    } finally {
        rangeRunning = false;
        notebookStateChange.fire();
    }
};

export const runAllCells = () => runRange(0, CELLS.length - 1);

/** Interrupt whichever cell is running, if any. */
export const interruptRunning = () => {
    for (const entry of CELLS) entry.requestStop?.();
};

/**
 * Restart the kernel, Jupyter-style: interrupt whatever is running and wait for
 * it to actually finish (a cell left running on the old VM would write its
 * result into the fresh In/Out, and a run-all would carry on into the new
 * kernel), then swap in a fresh VM. Cells and outputs stay; variables, audit
 * hooks, imported modules, grammar extensions and In/Out go. The per-cell
 * execution state goes too, or renumberCells would rebuild In/Out from it on
 * the next structural change.
 */
export const restartKernelKeepingCells = async () => {
    interruptRunning();
    while (anyRunning() || rangeRunning) await notebookStateChange.next();
    resetKernel();
    for (const entry of CELLS) {
        entry.executionCount = null;
        entry.lastSource = null;
        entry.lastResult = undefined;
        // grammar extensions are gone; re-highlight with the fresh one
        (entry.input as { update?: () => void }).update?.();
    }
    renumberCells();
    notebookStateChange.fire();
};

/**
 * Restore a notebook state from history (undo/redo). Cells whose identity
 * (type/source/outputs) is unchanged are kept live -- same editor, same output
 * DOM, no "saved output" note appearing -- and only cells that actually changed
 * are recreated from the saved state, with the note when they carry outputs.
 * The kernel environment is not rewound; this is cell-state undo, like
 * Jupyter's, not time travel for variables.
 */
export const restoreNotebook = (target: NotebookCell[]) => {
    if (anyRunning()) interruptRunning();
    const currentKeys = serializeNotebook(CELLS).cells.map(cellIdentityKey);
    const matched = matchCells(currentKeys, target.map(cellIdentityKey));
    const kept = new Set(
        matched.filter((index): index is number => index !== null),
    );
    const previousCurrent = current;
    const restored: CellEntry[] = target.map((cell, index) => {
        const reuse = matched[index];
        return reuse !== null && reuse !== undefined
            ? CELLS[reuse]!
            : insertCell(CELLS.length, cell.source.join(""), false, cell);
    });
    // drop cells the target does not have (insertCell appended the
    // recreated ones to CELLS; rebuild the list in target order)
    for (const [index, entry] of CELLS.entries())
        if (!kept.has(index) && !restored.includes(entry))
            entry.element.remove();
    CELLS.length = 0;
    CELLS.push(...restored);
    for (const entry of restored) notebook.append(entry.element);
    renumberCells();
    const focus =
        previousCurrent && restored.includes(previousCurrent)
            ? previousCurrent
            : (restored[matched.findIndex((index) => index === null)] ??
              last(restored));
    if (focus) focusCell(focus);
    notebookStateChange.fire();
};

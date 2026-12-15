import codeInput from "@webcoder49/code-input";
import Indent from "@webcoder49/code-input/plugins/indent.mjs";
import { last } from "lib0/array";
import { highlightLinesToHTML, KeyboardInterrupt } from "../../src";
import { ErrorView, errorOutput } from "./errors";
import {
    inArray,
    kernelHooks,
    outArray,
    replModule,
    showValue,
    sources,
    vm,
} from "./kernel";
import {
    RICH_ERROR_MIME,
    splitLines,
    type CellOutput,
    type NotebookCell,
} from "./nbformat";
import { insertAt, moveBy, removeAt, runRangeIndices } from "./cell-ops";
import { IconButton } from "./icons";
import { saveToHash } from "./sharing";
import { SingleEvent } from "@r47onfire/game-math";

codeInput.registerTemplate(
    "backolon",
    new codeInput.Template(
        (codeElement: HTMLElement) => {
            // Why the hell does code-input-js append a newline??
            const text = (codeElement.textContent ?? "").replace(/\n$/, "");
            codeElement.innerHTML = highlightLinesToHTML(
                text,
                replModule.grammar,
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

export const notebook = document.querySelector("#notebook")!;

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
        const submit = (
            <button class="inline-input-submit" title="Submit input (Enter)">
                &#9166;
            </button>
        );
        const row = (
            <div class="inline-input">
                <span class="stdout">{label}</span>
                {field}
                {submit}
            </div>
        );
        currentOutputHTML?.append(row);
        field.focus();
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
        submit.addEventListener("click", finish);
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
    });
};

// The kernel's print/input hooks write into the running cell's output.
kernelHooks.appendOutput = appendOutput;
kernelHooks.inlineInput = inlineInput;

export interface CellEntry {
    element: HTMLElement;
    input: HTMLTextAreaElement;
    output: HTMLElement;
    outputs: CellOutput[];
    executionCount: number | null;
    /** Source/result of the last run, for rebuilding In/Out on renumber. */
    lastSource: string | null;
    lastResult: unknown;
    running: boolean;
    requestStop: (() => void) | undefined;
    run: (options?: { appendFresh?: boolean }) => Promise<boolean>;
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
const renumberCells = () => {
    inArray.length = 1;
    outArray.length = 1;
    CELLS.forEach((entry, index) => {
        const number = index + 1;
        entry.element.querySelector(".cell-number")!.textContent =
            `In.${number}`;
        if (entry.executionCount !== null) {
            entry.executionCount = number;
            inArray[number] = entry.lastSource;
            outArray[number] = entry.lastResult;
        }
    });
};

const focusCell = (entry: CellEntry) => {
    current = entry;
    entry.input.focus?.();
    notebookStateChange.fire();
};

export const insertCell = (
    index: number,
    source = "",
    focus = true,
    shared?: NotebookCell,
): CellEntry => {
    const input = (
        <code-input
            class="code-input_autogrow_height code-input_wrap"
            template="backolon"
            placeholder="Type Backolon here; Ctrl+Enter runs it"
        ></code-input>
    ) as HTMLTextAreaElement;
    input.value = source;
    const output = <div class="cell-output" />;
    const runButton = (
        <button class="cell-run" title="Run cell (Ctrl+Enter)">
            &#9654; Run
        </button>
    ) as HTMLButtonElement;

    const entry: CellEntry = {
        element: undefined as unknown as HTMLElement,
        input,
        output,
        outputs: shared?.outputs ?? [],
        executionCount: shared?.execution_count ?? null,
        lastSource: shared ? source : null,
        lastResult: undefined,
        running: false,
        requestStop: undefined,
        run: async () => false,
    };

    const perCellToolbar = (
        <span class="cell-actions">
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
                onClick={() => insertCell(CELLS.indexOf(entry))}
            />
            <IconButton
                icon="addBelow"
                title="Add cell below"
                onClick={() => insertCell(CELLS.indexOf(entry) + 1)}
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
                {perCellToolbar}
                {runButton}
            </div>
            {input}
            {output}
        </section>
    ) as HTMLElement;
    entry.element = cell;

    const at = insertAt(CELLS, index, entry);
    const next = CELLS[at + 1];
    if (next) notebook.insertBefore(cell, next.element);
    else notebook.append(cell);
    renumberCells();
    if (entry.outputs.length > 0) {
        output.append(
            <div class="shared-output-note">shared output</div>,
            ...renderOutputs(entry.outputs),
        );
    }
    if (focus) focusCell(entry);
    else if (!current) current = entry;
    input.addEventListener("input", () => saveToHash(CELLS));
    cell.addEventListener("focusin", () => {
        current = entry;
        notebookStateChange.fire();
    });
    cell.addEventListener("click", () => {
        current = entry;
        notebookStateChange.fire();
    });

    entry.run = async (options) => {
        if (entry.running) return false;
        entry.running = true;
        current = entry;
        const number = CELLS.indexOf(entry) + 1;
        const text: string = input.value;
        output.replaceChildren();
        entry.outputs = [];
        entry.executionCount = number;
        entry.lastSource = text;
        renumberCells();
        saveToHash(CELLS);
        notebookStateChange.fire();

        let stop = false;
        const stopButton = (
            <button class="cell-stop" title="Interrupt running code (Ctrl+C)">
                &#9632; Stop
            </button>
        );
        const requestStop = () => {
            stop = true;
            // if parked on an input box, cancel it now: shouldStop alone
            // would only be noticed after the input is submitted
            cancelCurrentInput?.();
        };
        entry.requestStop = requestStop;
        stopButton.addEventListener("click", requestStop);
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
        sources.set(url.href, text);
        inArray[number] = text;
        let succeeded = true;
        try {
            const result = await vm.evalText(replModule, url, text, () => stop);
            entry.lastResult = result;
            outArray[number] = result;
            if (result !== undefined) {
                appendOutput(`=> ${showValue(result)}\n`, "result");
                // appendOutput recorded a stream; a result is its own type
                entry.outputs[entry.outputs.length - 1] = {
                    output_type: "execute_result",
                    execution_count: number,
                    data: { "text/plain": splitLines(showValue(result)) },
                };
            }
        } catch (error) {
            succeeded = false;
            const recorded = errorOutput(error);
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
            saveToHash(CELLS);
            notebookStateChange.fire();
        }
        // running the last cell appends a fresh one, notebook-style
        if (options?.appendFresh !== false && last(CELLS) === entry) addCell();
        return succeeded;
    };
    runButton.addEventListener("click", () => entry.run());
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
            }
        },
        true,
    );
    return entry;
};

export const addCell = (source = "", focus = true, shared?: NotebookCell) =>
    insertCell(CELLS.length, source, focus, shared);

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

export const duplicateCell = (entry: CellEntry): CellEntry =>
    insertCell(CELLS.indexOf(entry) + 1, entry.input.value, true, {
        cell_type: "code",
        execution_count: entry.executionCount,
        source: splitLines(entry.input.value),
        // deep copy, so running one copy does not mutate the other
        outputs: JSON.parse(JSON.stringify(entry.outputs)),
    });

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
        )
            addCell();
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

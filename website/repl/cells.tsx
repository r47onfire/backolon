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
import { saveToHash } from "./sharing";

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

export const cells: {
    input: HTMLTextAreaElement;
    output: HTMLElement;
    outputs: CellOutput[];
    executionCount: number | null;
}[] = [];

export const addCell = (source = "", focus = true, shared?: NotebookCell) => {
    const number = cells.length + 1;
    const input = (
        <code-input
            class="code-input_autogrow_height code-input_wrap"
            template="backolon"
            placeholder="Type Backolon here; Ctrl+Enter runs it"
        ></code-input>
    ) as HTMLTextAreaElement;
    input.value = source;
    const runButton = (
        <button class="cell-run" title="Run cell (Ctrl+Enter)">
            &#9654; Run
        </button>
    );
    const output = <div class="cell-output" />;
    const cell = (
        <section class="cell">
            <div class="cell-toolbar">
                <span class="cell-number">In.{number}</span>
                {runButton}
            </div>
            {input}
            {output}
        </section>
    );
    notebook.append(cell);
    const entry = {
        input,
        output,
        outputs: shared?.outputs ?? ([] as CellOutput[]),
        executionCount: shared?.execution_count ?? null,
    };
    cells.push(entry);
    if (entry.outputs.length > 0) {
        output.append(
            <div class="shared-output-note">shared output</div>,
            ...renderOutputs(entry.outputs),
        );
    }
    if (focus) input.focus?.();
    input.addEventListener("input", () => saveToHash(cells));

    let running = false;
    const run = async () => {
        if (running) return;
        running = true;
        const text: string = input.value;
        output.replaceChildren();
        entry.outputs = [];
        entry.executionCount = number;
        saveToHash(cells);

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
        try {
            const result = await vm.evalText(replModule, url, text, () => stop);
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
            currentOutputHTML = undefined;
            currentOutputList = undefined;
            stopButton.replaceWith(runButton);
            running = false;
            saveToHash(cells);
        }
        // running the last cell appends a fresh one, notebook-style
        if (last(cells) === entry) addCell();
    };
    runButton.addEventListener("click", run);
    // capture phase: code-input's own keydown handler on the textarea
    // would otherwise insert the newline before this runs, so running a
    // cell with the cursor mid-line would edit the source first
    cell.addEventListener(
        "keydown",
        (event) => {
            if (event.key === "Enter" && event.ctrlKey) {
                event.preventDefault();
                event.stopPropagation();
                run();
            }
        },
        true,
    );
    return entry;
};

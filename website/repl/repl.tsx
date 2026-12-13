import type {
    ICodeCell,
    IError,
    IExecuteResult,
    INotebookContent,
    IStream,
} from "@jupyterlab/nbformat";
import { LinkedList_toArray } from "@r47onfire/game-math";
import { format } from "@r47onfire/lyra";
import codeInput from "@webcoder49/code-input";
import Indent from "@webcoder49/code-input/plugins/indent.mjs";
import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import { isArray, last } from "lib0/array";
import { max } from "lib0/math";
import {
    BackolonVM,
    BaseBackolonError,
    Block,
    compressStackTree,
    Context,
    english,
    highlightLinesToHTML,
    Importer,
    IndexResolver,
    KeyboardInterrupt,
    Lambda,
    Module,
    StackEntryKind,
    StackTreeNode,
    TaskGen,
} from "../../src";
import {
    globalPreferences,
    preferenceChanged,
    updatePreferences,
} from "./preferences";

// ---------------------------------------------------------------------------
// The VM: one module shared by every cell, so bindings (and grammar patches
// from use()) persist across cells like a notebook kernel.

let currentOutputHTML: HTMLElement | undefined;
/** Structured outputs of the cell currently running, for serialization. */
let currentOutputList: CellOutput[] | undefined;
/** Cancels the inline input currently waiting, if any (Stop / Ctrl-C). */
let cancelCurrentInput: (() => void) | undefined;

class ReplVM extends BackolonVM {
    constructor() {
        super(new Importer(new IndexResolver(), []));
    }
    *printhook(_ctx: Context, items: unknown[]): TaskGen<void> {
        appendOutput(
            items
                .map((x) => (typeof x === "string" ? x : showValue(x)))
                .join(" ") + "\n",
            "stdout",
        );
    }
    *inputhook(_ctx: Context, prompt?: unknown): TaskGen<string> {
        // inline input box in the cell's output, frozen on submit like
        // everything else; the task parks on the promise until then
        const label =
            typeof prompt === "string" ? prompt : showValue(prompt ?? "");
        return yield inlineInput(label);
    }
}

const vm = new ReplVM();
let replModule: Module;
/** Cell sources and results */
let inArray: (string | null)[] = [null];
let outArray: any[] = [null];
const initializeModule = () => {
    replModule = vm.createAndCacheModule(new URL("repl:main"), null);
    inArray = [null];
    outArray = [null];
    replModule.reserve("In", inArray);
    replModule.reserve("Out", outArray);
};
initializeModule();

/** Source of every cell run, by the URL its code ran under, for tracebacks. */
const sources = new Map<string, string>();

// ---------------------------------------------------------------------------
// Value display (until repr lands, issue #22)

const showValue = (value: unknown): string => {
    if (value === undefined) return "undefined";
    if (value === null) return "null";
    if (typeof value === "string") return JSON.stringify(value);
    if (isArray(value)) return `[${value.map(showValue).join(", ")}]`;
    if (value instanceof Map)
        return `%[${[...value].map(([k, v]) => `${showValue(k)}: ${showValue(v)}`).join(", ")}]`;
    if (value instanceof Set)
        return `%[${[...value].map(showValue).join(", ")}]`;
    if (value instanceof Module) return `<module ${value.id.href}>`;
    if (value instanceof Lambda)
        return `<fn${value.name ? " " + String(value.name) : ""}>`;
    if (value instanceof Block) return `<block>`;
    if (typeof value === "object") {
        const entries = Object.entries(value as Record<string, unknown>);
        if (entries.length)
            return `[${entries.map(([k, v]) => `${k}: ${showValue(v)}`).join(", ")}]`;
    }
    return String(value);
};

// ---------------------------------------------------------------------------
// Rich error rendering: name + formatted message, then the compressed stack
// tree as nested frames with source snippets, then cause and children nested
// under it, recursively. Built with vanilla JSX: real DOM, no innerHTML, so
// error text is escaped by construction.

const frameLabel = (node: Extract<StackTreeNode, { leaf: true }>) => {
    const name = node.name ? String(node.name) : undefined;
    switch (node.kind) {
        case StackEntryKind.SYNTAX:
            return `syntax in ${name ?? "?"}`;
        case StackEntryKind.FUNCTION:
            return name ?? "<anonymous fn>";
        case StackEntryKind.MACRO_EXPANSION_RESULT:
            return `<macro ${name ?? "???"}>`;
        case StackEntryKind.PARAMETER:
            return `parameter ${name ?? "?"}`;
        case StackEntryKind.CONTROL_FLOW:
            return name ?? "<control flow>";
    }
};

// ---------------------------------------------------------------------------
// Cells: notebook-style. Every cell stays editable and can be re-run;
// Ctrl+Enter (or Run) runs it, output attaches below, and running the
// last cell appends a fresh one. Enter is a newline. The whole session
// (every cell's source) lives in the URL hash, fflate-compressed, so a
// link shares the notebook.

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

const notebook = document.querySelector("#notebook")!;

/**
 * One cell output, in nbformat shape (the .ipynb JSON format): stream text, an
 * execute_result, or an error with a traceback. The notebook serializes to this
 * -- in the URL hash and in .bknb files -- never to HTML, so restoring a
 * session renders text, not untrusted markup.
 */
/** A stack frame as data, so a shared error renders as richly as a live one. */
type RichFrame =
    | { count: number; children: RichFrame[] }
    | {
          label: string;
          kind?: StackEntryKind;
          url: string;
          line: number;
          col: number;
          source?: string;
          carets?: string;
      };
type RichError = {
    ename: string;
    evalue: string;
    frames: RichFrame[];
    cause?: RichError;
    children: RichError[];
};
const RICH_ERROR_MIME = "application/vnd.backolon.error+json";

// nbformat's IStream/IExecuteResult/IError, narrowed to what we produce
// (their index signatures otherwise widen every field to PartialJSONValue)
type CellOutput =
    | (Pick<IStream, "output_type"> & {
          name: "stdout" | "stdin";
          text: string[];
      })
    | (Pick<IExecuteResult, "output_type"> & {
          execution_count: number;
          data: { "text/plain": string[] };
      })
    | (Pick<IError, "output_type" | "ename" | "evalue"> & {
          traceback: string[];
          // not nbformat, but nothing else reads these files: the rich
          // error as data, with ename/evalue/traceback as the fallback
          data?: { [RICH_ERROR_MIME]: RichError };
      });

const splitLines = (text: string): string[] =>
    text.split(/(?<=\n)/).filter((line) => line.length > 0);

const appendOutput = (text: string, className: string) => {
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

/** Every rendered error, so changing verbosity re-renders them all. */
const renderedErrors: { error: RichError; element: HTMLElement }[] = [];
preferenceChanged.add(() => {
    for (let i = renderedErrors.length - 1; i >= 0; i--)
        if (!renderedErrors[i]!.element.isConnected)
            renderedErrors.splice(i, 1);
    for (const entry of renderedErrors) {
        const fresh = <ErrorView error={entry.error} updating={true} />;
        entry.element.replaceWith(fresh);
        entry.element = fresh;
    }
});

const RichFrameView = ({ frame }: { frame: RichFrame }): HTMLElement => {
    if (
        "kind" in frame &&
        frame.kind !== undefined &&
        frame.kind > globalPreferences.errorVerbosity
    )
        return <li class="frame-hidden" />;
    if ("count" in frame)
        return (
            <li class="frame-group">
                <span class="frame-repeat">repeated {frame.count} times:</span>
                <ul>
                    {frame.children.map((child) => (
                        <RichFrameView frame={child} />
                    ))}
                </ul>
            </li>
        );
    return (
        <li class="frame">
            <span class="frame-location">at </span>
            <span class="frame-name">{frame.label}</span>{" "}
            <span class="frame-location">
                {frame.url}:{frame.line}:{frame.col}
            </span>
            {frame.source !== undefined ? (
                <pre class="frame-source">
                    {frame.source}
                    {"\n"}
                    <span class="frame-caret">{frame.carets}</span>
                </pre>
            ) : (
                ""
            )}
        </li>
    );
};

/**
 * The one error renderer, for live and restored errors alike: a live error is
 * first turned into its RichError data (the same data that serializes into the
 * notebook), then rendered from that.
 */
const ErrorView = ({
    error,
    updating = false,
}: {
    error: RichError;
    updating?: boolean;
}): HTMLElement => {
    const element = (
        <div class="error">
            <span class="error-name">{error.ename}</span>: {error.evalue}
            {error.frames.length > 0 ? (
                <ul class="traceback">
                    {error.frames.map((frame) => (
                        <RichFrameView frame={frame} />
                    ))}
                </ul>
            ) : (
                ""
            )}
            {error.cause ? (
                <div class="error-cause">
                    <span class="error-cause-label">caused by:</span>
                    <ErrorView error={error.cause} />
                </div>
            ) : (
                ""
            )}
            {error.children.length > 0 ? (
                <div class="error-children">
                    {error.children.map((child) => (
                        <ErrorView error={child} />
                    ))}
                </div>
            ) : (
                ""
            )}
        </div>
    );
    if (!updating) renderedErrors.push({ error, element });
    return element;
};

const richFrame = (node: StackTreeNode): RichFrame => {
    if (!node.leaf)
        return { count: node.count, children: node.children.map(richFrame) };
    const { location } = node;
    const source = sources.get(location.file.href)?.split("\n")[
        location.startLine
    ];
    return {
        label: frameLabel(node),
        kind: node.kind,
        url: location.file.href,
        line: location.startLine + 1,
        col: location.startCol + 1,
        source,
        carets:
            source === undefined
                ? undefined
                : " ".repeat(location.startCol) +
                  "^".repeat(
                      max(
                          1,
                          (location.endLine === location.startLine
                              ? location.endCol
                              : source.length) - location.startCol,
                      ),
                  ),
    };
};

/** Flatten a compressed stack tree to traceback lines, nbformat-style. */
const tracebackLines = (nodes: StackTreeNode[], indent = ""): string[] => {
    const lines: string[] = [];
    for (const node of nodes) {
        if (!node.leaf) {
            lines.push(`${indent}repeated ${node.count} times:\n`);
            lines.push(...tracebackLines(node.children, indent + "  "));
            continue;
        }
        const { location } = node;
        lines.push(
            `${indent}at ${frameLabel(node)} ${location.file.href}:${location.startLine + 1}:${location.startCol + 1}\n`,
        );
        const line = sources.get(location.file.href)?.split("\n")[
            location.startLine
        ];
        if (line !== undefined) {
            const caret =
                " ".repeat(location.startCol) +
                "^".repeat(
                    max(
                        1,
                        (location.endLine === location.startLine
                            ? location.endCol
                            : line.length) - location.startCol,
                    ),
                );
            lines.push(`${indent}${line}\n${indent}${caret}\n`);
        }
    }
    return lines;
};

const errorOutput = (error: unknown): CellOutput => {
    if (!(error instanceof BaseBackolonError))
        return {
            output_type: "error",
            ename: "Error",
            evalue: String(error),
            traceback: splitLines(String((error as any)?.stack ?? "")),
        };
    let message: string;
    try {
        message = format(`{${error.message}}`, error.offense, {
            catalog: english,
        });
    } catch {
        message = error.message ?? "";
    }
    const traceback = tracebackLines(
        compressStackTree(LinkedList_toArray(error.traceback)),
    );
    if (error.cause !== undefined) {
        const cause = errorOutput(error.cause);
        if (cause.output_type === "error")
            traceback.push(
                `caused by: ${cause.ename}: ${cause.evalue}\n`,
                ...cause.traceback,
            );
    }
    for (const child of error.children) {
        const childOutput = errorOutput(child);
        if (childOutput.output_type === "error")
            traceback.push(
                `${childOutput.ename}: ${childOutput.evalue}\n`,
                ...childOutput.traceback,
            );
    }
    const ename =
        vm.builtins.bindings
            .entries()
            .find(([, value]) => error.constructor === value)?.[0]
            ?.toString() ?? error.name;
    const richCause =
        error.cause !== undefined ? errorOutput(error.cause) : undefined;
    return {
        output_type: "error",
        ename,
        evalue: message,
        traceback,
        data: {
            [RICH_ERROR_MIME]: {
                ename,
                evalue: message,
                frames: compressStackTree(
                    LinkedList_toArray(error.traceback),
                ).map(richFrame),
                cause:
                    richCause?.output_type === "error"
                        ? richCause.data?.[RICH_ERROR_MIME]
                        : undefined,
                children: error.children.flatMap((child) => {
                    const out = errorOutput(child);
                    const rich =
                        out.output_type === "error"
                            ? out.data?.[RICH_ERROR_MIME]
                            : undefined;
                    return rich ? [rich] : [];
                }),
            },
        },
    };
};

/** Ask for input inline in the current cell's output. */
const inlineInput = (label: string): Promise<string | null> => {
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

type NotebookCell = Omit<
    ICodeCell,
    "outputs" | "source" | "metadata" | "execution_count"
> & {
    execution_count: number | null;
    source: string[];
    outputs: CellOutput[];
};
type Notebook = Omit<INotebookContent, "cells"> & { cells: NotebookCell[] };

const cells: {
    input: HTMLTextAreaElement;
    output: HTMLElement;
    outputs: CellOutput[];
    executionCount: number | null;
}[] = [];

const serializeNotebook = (): Notebook => {
    return {
        nbformat: 4,
        nbformat_minor: 5,
        metadata: { language_info: { name: "backolon" } },
        cells: cells.map((c) => ({
            cell_type: "code",
            execution_count: c.executionCount,
            source: splitLines(c.input.value),
            outputs: c.outputs,
        })),
    };
};

const isCellOutput = (x: any): x is CellOutput =>
    x &&
    ((x.output_type === "stream" &&
        (x.name === "stdout" || x.name === "stdin") &&
        isArray(x.text)) ||
        (x.output_type === "execute_result" &&
            isArray(x.data?.["text/plain"])) ||
        (x.output_type === "error" &&
            typeof x.ename === "string" &&
            typeof x.evalue === "string" &&
            isArray(x.traceback)));

const parseNotebook = (parsed: any): NotebookCell[] | undefined => {
    // nbformat notebook (hash or .bknb file)
    if (isArray(parsed?.cells))
        return parsed.cells
            .filter((c: any) => c?.cell_type === "code")
            .map((c: any) => ({
                cell_type: "code" as const,
                execution_count:
                    typeof c.execution_count === "number"
                        ? c.execution_count
                        : null,
                source: isArray(c.source) ? c.source : [String(c.source ?? "")],
                outputs: isArray(c.outputs)
                    ? c.outputs.filter(isCellOutput)
                    : [],
            }));
    // older hash formats: bare sources, or {source, output} with HTML
    // output, which is dropped rather than rendered
    if (isArray(parsed) && parsed.every((x) => typeof x === "string"))
        return parsed.map((source) => ({
            cell_type: "code" as const,
            execution_count: null,
            source: splitLines(source),
            outputs: [],
        }));
    if (
        isArray(parsed) &&
        parsed.every((x) => x && typeof x.source === "string")
    )
        return parsed.map((x) => ({
            cell_type: "code" as const,
            execution_count: null,
            source: splitLines(x.source),
            outputs: [],
        }));
    return undefined;
};

const toBase64Url = (bytes: Uint8Array) =>
    bytes
        .toBase64()
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "");
const fromBase64Url = (text: string) =>
    Uint8Array.fromBase64(text.replaceAll("-", "+").replaceAll("_", "/"));

/** Put the notebook JSON in the hash, so the URL shares the session. */
const saveToHash = () => {
    const packed = toBase64Url(
        deflateSync(strToU8(JSON.stringify(serializeNotebook()))),
    );
    history.replaceState(null, "", `#${packed}`);
};

const loadFromHash = (): NotebookCell[] | undefined => {
    if (!location.hash || location.hash === "#") return undefined;
    try {
        return parseNotebook(
            JSON.parse(
                strFromU8(inflateSync(fromBase64Url(location.hash.slice(1)))),
            ),
        );
    } catch (e: any) {
        return [
            {
                cell_type: "code",
                execution_count: null,
                source: [
                    "##[[\n",
                    "Error loading from URL hash:\n",
                    String(e?.stack ?? e),
                    "\n##]]",
                ],
                outputs: [],
            },
        ];
    }
};

const addCell = (source = "", focus = true, shared?: NotebookCell) => {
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
    input.addEventListener("input", saveToHash);

    let running = false;
    const run = async () => {
        if (running) return;
        running = true;
        const text: string = input.value;
        output.replaceChildren();
        entry.outputs = [];
        entry.executionCount = number;
        saveToHash();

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
            saveToHash();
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

// Export / import the notebook as a .bknb file (the same nbformat JSON
// the hash carries, uncompressed).
const exportButton = <button class="notebook-button">Export</button>;
exportButton.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(serializeNotebook(), null, 1)], {
        type: "application/json",
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "notebook.bknb";
    link.click();
    URL.revokeObjectURL(link.href);
});
const importButton = <button class="notebook-button">Import</button>;
importButton.addEventListener("click", () => {
    const isDefault =
        cells.length === 1 &&
        cells[0]!.input.value === defaultSource &&
        cells[0]!.outputs.length === 0;
    if (
        !isDefault &&
        !confirm(
            "Importing replaces your current cells and resets the environment. Continue?",
        )
    )
        return;
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = ".bknb,.ipynb,application/json";
    picker.addEventListener("change", async () => {
        const file = picker.files?.[0];
        if (!file) return;
        const imported = parseNotebook(JSON.parse(await file.text()));
        if (!imported?.length) return;
        notebook.replaceChildren();
        cells.length = 0;
        sources.clear();
        initializeModule();
        for (const cell of imported) addCell(cell.source.join(""), false, cell);
        saveToHash();
    });
    picker.click();
});
const verbositySlider = (
    <input
        type="range"
        min="0"
        max="4"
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

const defaultSource = [
    `## Welcome to the Backolon REPL!`,
    `## Enter adds a line; Ctrl+Enter runs a cell.`,
    `let greet = fn(name) "Hello, \\(name)!"`,
    `input "Your name: " |> greet it |> print it`,
].join("\n");

const shared = loadFromHash();
if (shared?.length) {
    for (const cell of shared) addCell(cell.source.join(""), false, cell);
    last(cells)?.input.focus?.();
} else {
    addCell(defaultSource);
}

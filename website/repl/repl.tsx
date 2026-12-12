import { LinkedList_toArray } from "@r47onfire/game-math";
import { format } from "@r47onfire/lyra";
import codeInput from "@webcoder49/code-input";
import Indent from "@webcoder49/code-input/plugins/indent.mjs";
import { isArray } from "lib0/array";
import { max } from "lib0/math";
import {
    BackolonVM,
    BaseBackolonError,
    Block,
    compressStackTree,
    Context,
    english,
    highlightToHTML,
    Importer,
    IndexResolver,
    Lambda,
    Module,
    StackEntryKind,
    StackTreeNode,
    TaskGen,
} from "../../src";

// ---------------------------------------------------------------------------
// The VM: one module shared by every cell, so bindings (and grammar patches
// from use()) persist across cells like a notebook kernel.

let currentOutput: HTMLElement | undefined;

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
const replModule = vm.createAndCacheModule(new URL("repl:main"), null);

/** Source of every cell run, by the URL its code ran under, for tracebacks. */
const sources = new Map<string, string>();

// ---------------------------------------------------------------------------
// Value display (until repr lands, issue #22)

function showValue(value: unknown): string {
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
}

// ---------------------------------------------------------------------------
// Rich error rendering: name + formatted message, then the compressed stack
// tree as nested frames with source snippets, then cause and children nested
// under it, recursively. Built with vanilla JSX: real DOM, no innerHTML, so
// error text is escaped by construction.

function frameLabel(node: Extract<StackTreeNode, { leaf: true }>) {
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
}

function Frame({ node }: { node: StackTreeNode }) {
    if (!node.leaf)
        return (
            <li class="frame-group">
                <span class="frame-repeat">repeated {node.count} times:</span>
                <ul>
                    {node.children.map((child) => (
                        <Frame node={child} />
                    ))}
                </ul>
            </li>
        );
    const { location } = node;
    const source = sources.get(location.file.href);
    const line = source?.split("\n")[location.startLine];
    const caret =
        line === undefined
            ? undefined
            : " ".repeat(location.startCol) +
              "^".repeat(
                  max(
                      1,
                      (location.endLine === location.startLine
                          ? location.endCol
                          : line.length) - location.startCol,
                  ),
              );
    return (
        <li class="frame">
            <span class="frame-name">{frameLabel(node)}</span>{" "}
            <span class="frame-location">
                {location.file.href}:{location.startLine + 1}:
                {location.startCol + 1}
            </span>
            {line !== undefined ? (
                <pre class="frame-source">
                    {line}
                    {"\n"}
                    <span class="frame-caret">{caret}</span>
                </pre>
            ) : (
                ""
            )}
        </li>
    );
}

function ErrorView({ error }: { error: unknown }) {
    if (!(error instanceof BaseBackolonError))
        return (
            <div class="error">
                <span class="error-name">Error</span>:{" "}
                {String((error as any)?.message ?? error)}
            </div>
        );
    let message: string;
    try {
        message = format(`{${error.message}}`, error.offense, {
            catalog: english,
        });
    } catch {
        message = error.message ?? "";
    }
    const frames = compressStackTree(LinkedList_toArray(error.traceback));
    return (
        <div class="error">
            <span class="error-name">{error.name}</span>: {message}
            {frames.length > 0 ? (
                <ul class="traceback">
                    {frames.map((node) => (
                        <Frame node={node} />
                    ))}
                </ul>
            ) : (
                ""
            )}
            {error.cause instanceof BaseBackolonError ? (
                <div class="error-cause">
                    <span class="error-cause-label">caused by:</span>
                    <ErrorView error={error.cause} />
                </div>
            ) : error.cause !== undefined ? (
                <div class="error-cause">
                    <span class="error-cause-label">caused by:</span>{" "}
                    {String((error.cause as any)?.message ?? error.cause)}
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
}

// ---------------------------------------------------------------------------
// Cells: one active input at the bottom, like a normal REPL. Enter (or the
// Run button) runs it and locks it into the history above -- highlighted,
// read-only, output attached -- and a fresh empty cell takes its place.
// Shift+Enter is a newline, so cells can hold multiple lines.

codeInput.registerTemplate(
    "backolon",
    new codeInput.Template(
        (codeElement: HTMLElement) => {
            codeElement.innerHTML = highlightToHTML(
                codeElement.textContent ?? "",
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
let cellCount = 0;

function appendOutput(text: string, className: string) {
    if (!currentOutput) return;
    currentOutput.append(<pre class={className}>{text}</pre>);
}

/** Ask for a line of input inline in the current cell's output. */
function inlineInput(label: string): Promise<string> {
    return new Promise((resolve) => {
        const field = <input class="inline-input-field" type="text" />;
        const submit = (
            <button class="inline-input-submit" title="Submit input (Enter)">
                &#9166;
            </button>
        );
        const row = (
            <div class="inline-input">
                <span class="inline-input-label">{label}</span>
                {field}
                {submit}
            </div>
        );
        currentOutput?.append(row);
        (field as HTMLInputElement).focus();
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            const answer = (field as HTMLInputElement).value;
            // freeze it: prompt and answer as plain output text
            row.replaceWith(
                <pre class="stdin">
                    {label}
                    {answer}
                    {"\n"}
                </pre>,
            );
            resolve(answer);
        };
        submit.addEventListener("click", finish);
        field.addEventListener("keydown", (event) => {
            if ((event as KeyboardEvent).key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                finish();
            }
        });
    });
}

function addActiveCell(source = "") {
    cellCount++;
    const number = cellCount;
    const input = (
        <code-input
            class="code-input_autogrow_height"
            template="backolon"
            placeholder="Type Backolon here; Enter runs it"
        ></code-input>
    ) as HTMLTextAreaElement;
    input.value = source;
    const runButton = (
        <button class="cell-run" title="Run cell (Enter)">
            &#9654; Run
        </button>
    );
    const cell = (
        <section class="cell active">
            <div class="cell-toolbar">
                <span class="cell-number">In [{number}]</span>
                {runButton}
            </div>
            {input}
        </section>
    );
    notebook.append(cell);
    input.focus?.();

    let ran = false;
    const run = async () => {
        if (ran) return;
        ran = true;
        const text: string = input.value;
        // Lock the cell: swap the editor for highlighted, read-only code.
        const locked = (
            <pre class="cell-source">
                <code class="language-backolon"></code>
            </pre>
        );
        locked.querySelector("code")!.innerHTML = highlightToHTML(
            text,
            replModule.grammar,
        );
        const output = <div class="cell-output" />;
        cell.classList.remove("active");

        // stop button
        let stop = false;
        const stopButton = (
            <button class="cell-stop" title="Interrupt running code">
                &#9632; Stop
            </button>
        );
        stopButton.addEventListener("click", () => (stop = true));
        runButton.replaceWith(stopButton);
        input.replaceWith(locked);
        cell.append(output);

        currentOutput = output;
        const url = new URL(`repl:cell-${number}`);
        sources.set(url.href, text);
        try {
            const result = await vm.evalText(replModule, url, text, () => stop);
            if (result !== undefined)
                appendOutput(`=> ${showValue(result)}\n`, "result");
        } catch (error) {
            output.append(<ErrorView error={error} />);
            console.error(error);
        } finally {
            currentOutput = undefined;
            stopButton.remove();
        }
        if (!output.childNodes.length) output.remove();
        addActiveCell();
    };
    runButton.addEventListener("click", run);
    cell.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            run();
        }
    });
}

addActiveCell(
    [
        `## Welcome to the Backolon REPL!`,
        `## Enter runs a cell; Shift+Enter adds a line.`,
        `let greet = fn(name) "Hello, \\(name)!"`,
        `print greet input "Your name: "`,
    ].join("\n"),
);

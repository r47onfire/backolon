import { LinkedList_toArray } from "@r47onfire/game-math";
import { format } from "@r47onfire/lyra";
import {
    BaseBackolonError,
    compressStackTree,
    english,
    nameStackEntryKind,
    sourceSnippet,
    StackEntryKind,
    StackTreeNode,
    type BackolonVM,
} from "../../src";
import { RICH_ERROR_MIME, splitLines, type CellOutput } from "./nbformat";
import { globalPreferences, preferenceChanged } from "./preferences";

// ---------------------------------------------------------------------------
// Rich error rendering: name + formatted message, then the compressed stack
// tree as nested frames with source snippets, then cause and children nested
// under it, recursively. Built with vanilla JSX: real DOM, no innerHTML, so
// error text is escaped by construction.

/** A stack frame as data, so a shared error renders as richly as a live one. */
export type RichFrame =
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
export type RichError = {
    ename: string;
    evalue: string;
    frames: RichFrame[];
    cause?: RichError;
    children: RichError[];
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

const RichFrameView = ({
    frame,
    alwaysShow,
}: {
    frame: RichFrame;
    alwaysShow?: boolean;
}): HTMLElement => {
    if (
        !alwaysShow &&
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
            {frame.kind !== undefined ? (
                <span class="doc-chip frame-kind">
                    {StackEntryKind[frame.kind]
                        ?.toLowerCase()
                        .replaceAll("_", " ")}
                </span>
            ) : (
                ""
            )}{" "}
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
export const ErrorView = ({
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
                    {error.frames.map((frame, i) => (
                        <RichFrameView frame={frame} alwaysShow={i === 0} />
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

const richFrame = (vm: BackolonVM, node: StackTreeNode): RichFrame => {
    if (!node.leaf)
        return {
            count: node.count,
            children: node.children.map((child) => richFrame(vm, child)),
        };
    const { location } = node;
    const snippet = sourceSnippet(vm.sources, location);
    return {
        label: nameStackEntryKind(node),
        kind: node.kind,
        url: location.file.href,
        line: location.startLine + 1,
        col: location.startCol + 1,
        source: snippet?.line,
        carets: snippet?.carets,
    };
};

/** Flatten a compressed stack tree to traceback lines, nbformat-style. */
const tracebackLines = (
    vm: BackolonVM,
    nodes: StackTreeNode[],
    indent = "",
): string[] => {
    const lines: string[] = [];
    for (const node of nodes) {
        if (!node.leaf) {
            lines.push(`${indent}repeated ${node.count} times:\n`);
            lines.push(...tracebackLines(vm, node.children, indent + "  "));
            continue;
        }
        const { location } = node;
        lines.push(
            `${indent}at ${nameStackEntryKind(node)} ${location.file.href}:${location.startLine + 1}:${location.startCol + 1}\n`,
        );
        const snippet = sourceSnippet(vm.sources, location);
        if (snippet)
            lines.push(
                `${indent}${snippet.line}\n${indent}${snippet.carets}\n`,
            );
    }
    return lines;
};

/**
 * The cell output for an error the given VM raised: snippets come from that
 * VM's recorded sources, so a kernel reset since cannot lose them.
 */
export const errorOutput = (vm: BackolonVM, error: unknown): CellOutput => {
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
        vm,
        compressStackTree(LinkedList_toArray(error.traceback)),
    );
    if (error.cause !== undefined) {
        const cause = errorOutput(vm, error.cause);
        if (cause.output_type === "error")
            traceback.push(
                `caused by: ${cause.ename}: ${cause.evalue}\n`,
                ...cause.traceback,
            );
    }
    for (const child of error.children) {
        const childOutput = errorOutput(vm, child);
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
        error.cause !== undefined ? errorOutput(vm, error.cause) : undefined;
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
                ).map((node) => richFrame(vm, node)),
                cause:
                    richCause?.output_type === "error"
                        ? richCause.data?.[RICH_ERROR_MIME]
                        : undefined,
                children: error.children.flatMap((child) => {
                    const out = errorOutput(vm, child);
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

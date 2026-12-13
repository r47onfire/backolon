import { LinkedList_toArray } from "@r47onfire/game-math";
import { format } from "@r47onfire/lyra";
import { max } from "lib0/math";
import {
    BaseBackolonError,
    compressStackTree,
    english,
    StackEntryKind,
    StackTreeNode,
} from "../../src";
import { sources, vm } from "./kernel";
import { RICH_ERROR_MIME, splitLines, type CellOutput } from "./nbformat";
import { globalPreferences, preferenceChanged } from "./preferences";

// ---------------------------------------------------------------------------
// Rich error rendering: name + formatted message, then the compressed stack
// tree as nested frames with source snippets, then cause and children nested
// under it, recursively. Built with vanilla JSX: real DOM, no innerHTML, so
// error text is escaped by construction.

export const frameLabel = (node: Extract<StackTreeNode, { leaf: true }>) => {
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

export const errorOutput = (error: unknown): CellOutput => {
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

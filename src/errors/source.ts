import type { Span } from "@r47onfire/nebula";

/**
 * Source texts for traceback snippets, by the href of the URL a span names. The
 * map itself lives on the VM (see BackolonVM.sources): keying by href, not by
 * URL object, because two URL objects with the same href name the same source.
 */
export type SourceMap = Record<string, string>;

/**
 * The source line a span points at, with a caret line underlining the span
 * within that line, if `sources` has the span's file. A span running past the
 * end of its first line is underlined to the end of the line.
 */
export const sourceSnippet = (
    sources: Readonly<SourceMap>,
    location: Span,
): { line: string; carets: string } | undefined => {
    const text = sources[location.file.href];
    if (text === undefined) return undefined;
    const lines = text.split("\n");
    let line = lines[location.startLine];
    if (line === undefined) return undefined;
    // A span at end of input after a trailing newline points at a blank
    // final line; show the last line with text, caret at its end, instead.
    if (line === "" && location.startCol === 0 && location.startLine > 0) {
        for (let i = location.startLine - 1; i >= 0; i--) {
            if (lines[i]!.trim()) {
                line = lines[i]!;
                return {
                    line,
                    carets: " ".repeat(line.length) + "^",
                };
            }
        }
    }
    const end =
        location.endLine === location.startLine ? location.endCol : line.length;
    const prefix = line.slice(0, location.startCol).replace(/[^\t]/g, " ");
    return {
        line,
        carets: prefix + "^".repeat(Math.max(1, end - location.startCol)),
    };
};

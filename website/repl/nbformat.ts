import type {
    ICodeCell,
    IError,
    IExecuteResult,
    IMarkdownCell,
    INotebookContent,
    IStream,
} from "@jupyterlab/nbformat";
import { isArray } from "lib0/array";
import type { RichError } from "./errors";

export const RICH_ERROR_MIME = "application/vnd.backolon.error+json";

/**
 * One cell output, in nbformat shape (the .ipynb JSON format): stream text, an
 * execute_result, or an error with a traceback. The notebook serializes to this
 * -- in the URL hash and in .bknb files -- never to HTML, so restoring a
 * session renders text, not untrusted markup.
 */
// nbformat's IStream/IExecuteResult/IError, narrowed to what we produce
// (their index signatures otherwise widen every field to PartialJSONValue)
export type CellOutput =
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

export const splitLines = (text: string): string[] =>
    text.split(/(?<=\n)/).filter((line) => line.length > 0);

export type CellType = "code" | "markdown";

export type NotebookCell =
    | (Omit<
          ICodeCell,
          "outputs" | "source" | "metadata" | "execution_count"
      > & {
          cell_type: "code";
          execution_count: number | null;
          source: string[];
          outputs: CellOutput[];
      })
    | (Omit<IMarkdownCell, "source" | "metadata"> & {
          cell_type: "markdown";
          source: string[];
      });
export type Notebook = Omit<INotebookContent, "cells"> & {
    cells: NotebookCell[];
};

/**
 * The slice of cell state serialization needs; the live cells live in cells.tsx
 * and are passed in.
 */
export interface SerializableCell {
    cellType: CellType;
    input: { value: string };
    outputs: CellOutput[];
    executionCount: number | null;
}

export const serializeNotebook = (cells: SerializableCell[]): Notebook => {
    return {
        nbformat: 4,
        nbformat_minor: 5,
        metadata: { language_info: { name: "backolon" } },
        cells: cells.map((c): NotebookCell =>
            c.cellType === "markdown"
                ? {
                      cell_type: "markdown",
                      source: splitLines(c.input.value),
                  }
                : {
                      cell_type: "code",
                      execution_count: c.executionCount,
                      source: splitLines(c.input.value),
                      outputs: c.outputs,
                  },
        ),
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

export const parseNotebook = (parsed: any): NotebookCell[] | undefined => {
    // If public format changes then put attempts to parse newer formats first
    // nbformat notebook (hash or .bknb file)
    if (isArray(parsed?.cells))
        return parsed.cells
            .filter(
                (c: any) =>
                    c?.cell_type === "code" ||
                    c?.cell_type === "markdown" ||
                    // older notebooks (and hand-written ones) may omit it
                    c?.cell_type === undefined,
            )
            .map((c: any): NotebookCell => {
                const source = isArray(c.source)
                    ? c.source.map(String)
                    : [String(c.source ?? "")];
                return c.cell_type === "markdown"
                    ? { cell_type: "markdown", source }
                    : {
                          cell_type: "code",
                          execution_count:
                              typeof c.execution_count === "number"
                                  ? c.execution_count
                                  : null,
                          source,
                          outputs: isArray(c.outputs)
                              ? c.outputs.filter(isCellOutput)
                              : [],
                      };
            });
    return undefined;
};

/**
 * Identity of a cell for undo/redo diffing: type, source, and outputs.
 * Execution counts are positional (renumbering rewrites them), so they are
 * excluded -- a cell that only moved keeps its live output instead of counting
 * as changed.
 */
export const cellIdentityKey = (cell: NotebookCell): string =>
    JSON.stringify(
        cell.cell_type === "markdown"
            ? ["markdown", cell.source]
            : [
                  "code",
                  cell.source,
                  cell.outputs.map((output) =>
                      output.output_type === "execute_result"
                          ? ["execute_result", output.data]
                          : output,
                  ),
              ],
    );

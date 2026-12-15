import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import {
    parseNotebook,
    serializeNotebook,
    type NotebookCell,
    type SerializableCell,
} from "./nbformat";
import { IconButton } from "./icons";

const toBase64Url = (bytes: Uint8Array) =>
    bytes
        .toBase64()
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "");
const fromBase64Url = (text: string) =>
    Uint8Array.fromBase64(text.replaceAll("-", "+").replaceAll("_", "/"));

/** Put the notebook JSON in the hash, so the URL shares the session. */
export const saveToHash = (cells: SerializableCell[]) => {
    const packed = toBase64Url(
        deflateSync(strToU8(JSON.stringify(serializeNotebook(cells)))),
    );
    history.replaceState(null, "", `#${packed}`);
};

export const loadFromHash = (): NotebookCell[] | undefined => {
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

// Export / import the notebook as a .bknb file (the same nbformat JSON
// the hash carries, uncompressed). The buttons are built here; what they
// act on (the live cells, resetting the environment) is passed in from
// the glue code, so this file does not import the cell code.

/** Download the notebook as a .bknb file. */
export const exportNotebook = (cells: SerializableCell[]) => {
    const blob = new Blob([JSON.stringify(serializeNotebook(cells), null, 1)], {
        type: "application/json",
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "notebook.bknb";
    link.click();
    URL.revokeObjectURL(link.href);
};

/** Save: shareable URL hash plus a .bknb download. */
export const saveNotebook = (cells: SerializableCell[]) => {
    saveToHash(cells);
    exportNotebook(cells);
};

export const makeExportButton = (
    getCells: () => SerializableCell[],
): HTMLElement => {
    const exportButton = <button class="notebook-button">Export</button>;
    exportButton.addEventListener("click", () => exportNotebook(getCells()));
    return exportButton;
};

export interface ImportTarget {
    /** True when the session is just the untouched default cell. */
    isDefault: () => boolean;
    /** Replace the session with the imported cells, resetting state. */
    replaceSession: (imported: NotebookCell[]) => void;
}

export const ImportButton = ({
    isDefault,
    replaceSession,
}: ImportTarget): HTMLElement => {
    const importButton = (
        <IconButton icon="import" title="Import notebook (.bknb/.ipynb)" />
    ) as HTMLButtonElement;
    importButton.addEventListener("click", () => {
        if (
            !isDefault() &&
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
            replaceSession(imported);
        });
        picker.click();
    });
    return importButton;
};

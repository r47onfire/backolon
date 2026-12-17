import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import {
    parseNotebook,
    serializeNotebook,
    splitLines,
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

const packCells = (cells: SerializableCell[]): string =>
    toBase64Url(deflateSync(strToU8(JSON.stringify(serializeNotebook(cells)))));

// Undo/redo is browser history: every notebook state lives in the URL
// hash (the sharing serialization), edits push a history entry, and
// back/forward (hashchange) restores. Typing is coalesced so it is
// not one entry per keystroke. The initial entry is only rewritten
// to carry the initial state when the first edit is pushed, so a
// ?notebook= URL stays clean until the user actually changes
// something -- and back then returns to that initial state.
let committedHash: string | undefined;
let pendingHash: string | undefined;
let pendingTimer: ReturnType<typeof setTimeout> | undefined;

/** Record the loaded state as the baseline history entry. */
export const initHashHistory = (cells: SerializableCell[]) => {
    committedHash = location.hash ? location.hash.slice(1) : packCells(cells);
    pendingHash = undefined;
};

const commitHash = (packed: string) => {
    if (packed === committedHash) return;
    if (location.hash.slice(1) !== committedHash)
        history.replaceState(null, "", `#${committedHash}`);
    history.pushState(null, "", `#${packed}`);
    committedHash = packed;
};

/** Push any coalesced edit now (save button, undo shortcut). */
export const flushHashHistory = () => {
    if (pendingTimer !== undefined) clearTimeout(pendingTimer);
    pendingTimer = undefined;
    if (pendingHash !== undefined) commitHash(pendingHash);
    pendingHash = undefined;
};

/**
 * Record a notebook state in the hash as a new history entry. Coalesced records
 * (typing) wait for a pause, so a burst of edits is one undo step; structural
 * changes record immediately.
 */
export const saveToHash = (cells: SerializableCell[], coalesce = false) => {
    const packed = packCells(cells);
    if (packed === committedHash && pendingHash === undefined) return;
    if (!coalesce) {
        if (pendingTimer !== undefined) clearTimeout(pendingTimer);
        pendingTimer = undefined;
        pendingHash = undefined;
        commitHash(packed);
        return;
    }
    pendingHash = packed;
    if (pendingTimer !== undefined) clearTimeout(pendingTimer);
    pendingTimer = setTimeout(flushHashHistory, 600);
};

/** After a hashchange restore, the hash is the committed state. */
export const noteHashRestored = () => {
    if (pendingTimer !== undefined) clearTimeout(pendingTimer);
    pendingTimer = undefined;
    pendingHash = undefined;
    committedHash = location.hash.slice(1);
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
                cell_type: "markdown",
                source: splitLines(
                    `# Error loading from URL hash\n\n\`\`\`text\n${String(e?.stack ?? e)}\n\`\`\`\n`,
                ),
            },
        ];
    }
};

/**
 * Fetch a notebook (.bknb/.ipynb nbformat JSON) from a URL: relative to the
 * REPL page, or absolute (subject to CORS). Throws with a readable message on
 * HTTP or parse failure.
 */
export const fetchNotebook = async (url: string): Promise<NotebookCell[]> => {
    const response = await fetch(url);
    if (!response.ok)
        throw new Error(
            `fetching ${url} failed: ${response.status} ${response.statusText}`,
        );
    const cells = parseNotebook(await response.json());
    if (!cells?.length)
        throw new Error(`${url} is not a notebook (no cells found)`);
    return cells;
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
    flushHashHistory();
    exportNotebook(cells);
};

export const ExportButton = ({
    getCells,
}: {
    getCells: () => SerializableCell[];
}): HTMLElement => (
    <IconButton
        icon="export"
        title="Export notebook (.bknb download)"
        onClick={() => exportNotebook(getCells())}
    />
);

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

/**
 * Pure helpers for notebook URL loading and undo/redo shortcuts. The
 * DOM/history wiring lives in sharing.tsx and repl.tsx; keeping these separate
 * makes them unit-testable without a browser.
 */

/** The ?notebook= URL to load, if present and non-empty. */
export const notebookParam = (search: string): string | null => {
    const value = new URLSearchParams(search).get("notebook");
    return value ? value : null;
};

/** Mac (and iOS) use Cmd where other platforms use Ctrl. */
export const isMacPlatform = (platform: string): boolean =>
    /mac|iphone|ipad|ipod/i.test(platform);

export interface ShortcutEvent {
    key: string;
    metaKey: boolean;
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
}

/**
 * Undo/redo shortcut for the platform: Cmd+Z / Cmd+Shift+Z / Cmd+Y on Mac, Ctrl
 * equivalents elsewhere. No key-commands library: this is the only
 * platform-dependent shortcut, and the modifier check is the whole of it.
 */
export const undoRedoAction = (
    event: ShortcutEvent,
    mac: boolean,
): "undo" | "redo" | null => {
    const primary = mac ? event.metaKey : event.ctrlKey;
    const other = mac ? event.ctrlKey : event.metaKey;
    if (!primary || other || event.altKey) return null;
    const key = event.key.toLowerCase();
    if (key === "z") return event.shiftKey ? "redo" : "undo";
    if (key === "y" && !event.shiftKey) return "redo";
    return null;
};

/**
 * Whether the event target is a text-editing surface, where Cmd/Ctrl+Z must
 * stay the editor's own text undo instead of notebook undo. code-input's inner
 * textarea counts, as do the inline input field and any contentEditable.
 */
export const isEditableTarget = (target: unknown): boolean => {
    if (!target || typeof target !== "object") return false;
    const el = target as {
        tagName?: string;
        isContentEditable?: boolean;
    };
    return (
        el.isContentEditable ||
        /^(textarea|input|select)$/i.test(el.tagName ?? "")
    );
};

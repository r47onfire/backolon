import type { CSTNode } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { readFileSync } from "node:fs";
import { parseBackolon } from "../../parse";
import { backolonGrammar } from "../builtins/grammar";

/** A lazy .bk body: the plugin's `ast` and `source` exports as a pair. */
export type BkBody = [ast: () => CSTNode<any>, source: () => string];

/**
 * The loadBody thunk for a module written in Backolon: pass the `.bk` import
 * and the module's URL.
 *
 * Unbundled (tests, a consumer importing the package source), the `.bk` import
 * is the file's path: read and parse it here, at most once per process (parsing
 * per VM wastes a LOT of time, especially in tests that create a new VM per
 * test). Bundled, the plugin has already turned the `.bk` import into a
 * `ast`/`source` thunks, so call sites must write the conditional inline --
 * `typeof bk.default !== "string" ? [bk.ast, bk.source] : bkBody(bk.default,
 * url)` -- for proper constant folding and elimination. Either way the pair
 * carries the source text, so the module helper can register it for traceback
 * snippets (bundled spans name the plugin's frozen:// URL, unbundled ones the
 * module URL passed here).
 */
export const bkBody = (filepath: string, url: string): BkBody => {
    let text: string | undefined;
    let cached: CSTNode<any> | undefined;
    const source = () => (text ??= readFileSync(filepath, "utf8"));
    const body = () =>
        (cached ??= condenseCST(
            parseBackolon(
                source(),
                new URL(url),
                0,
                "exprs",
                backolonGrammar,
                "exprs",
            ),
        ));
    return [body, source];
};

import type { CSTNode } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { readFileSync } from "node:fs";
import { parseBackolon } from "../../parse";
import { backolonGrammar } from "../builtins/grammar";

/**
 * The loadBody thunk for a module written in Backolon: pass the `.bk` import
 * and the module's URL.
 *
 * Unbundled (tests, a consumer importing the package source), the `.bk` import
 * is the file's path: read and parse it here, at most once per process (parsing
 * per VM wastes a LOT of time, especially in tests that create a new VM per
 * test). Bundled, the plugin has already turned the `.bk` import into a
 * frozen-CST thunk, so call sites must write the conditional inline -- `typeof
 * ast !== "string" ? ast : bkBody(ast, url)` -- for proper constant folding and
 * elimination.
 */
export const bkBody = (filepath: string, url: string): (() => CSTNode<any>) => {
    let cached: CSTNode<any> | undefined;
    return () => {
        return (cached ??= condenseCST(
            parseBackolon(
                readFileSync(filepath, "utf8"),
                new URL(url),
                0,
                "exprs",
                backolonGrammar,
                "exprs",
            ),
        ));
    };
};

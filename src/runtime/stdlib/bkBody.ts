import type { CSTNode } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { readFileSync } from "node:fs";
import { backolonGrammar } from "../builtins/grammar";
import { parseBackolon } from "../../parse";

/**
 * The loadBody thunk for a module written in Backolon: pass the `.bk` import
 * and the module's URL.
 *
 * This is the unbundled implementation, used when Backolon runs from source
 * (tests, a consumer importing the package source): the `.bk` import is the
 * file's path, parsed here at most once per process (parsing per VM wastes a
 * LOT of time, especially in tests that create a new VM per test).
 *
 * When bundling, the Backolon plugin -- which a consumer bundling Backolon
 * already needs for the `.bk` imports themselves -- redirects this module to
 * `bkBody.bundled.ts`, where the `.bk` import is already a frozen-CST thunk.
 * That keeps `node:fs` out of bundles entirely, with no build-time define for
 * the consumer to set.
 */
export const bkBody = (bkAst: unknown, url: string): (() => CSTNode<any>) => {
    if (typeof bkAst !== "string") return bkAst as () => CSTNode<any>;
    let cached: CSTNode<any> | undefined;
    return () =>
        (cached ??= condenseCST(
            parseBackolon(
                readFileSync(bkAst, "utf8"),
                new URL(url),
                0,
                "exprs",
                backolonGrammar,
                "exprs",
            ),
        ));
};

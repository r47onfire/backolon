import type { CSTNode } from "@r47onfire/nebula";

/**
 * The bundled implementation of `bkBody` (see `bkBody.ts`): the plugin has
 * already turned each `.bk` file into a frozen CST, and its lazy export is the
 * loadBody thunk, so there is nothing to read or parse -- and no `node:fs`
 * import for a browser bundle to choke on. The Backolon plugin redirects
 * `./bkBody` imports to this file when bundling.
 */
export const bkBody = (bkAst: unknown, url: string): (() => CSTNode<any>) => {
    if (typeof bkAst === "string")
        throw new Error(
            `bkBody(${url}): got a .bk file path in a bundled build; ` +
                "the Backolon plugin should have turned it into a frozen CST",
        );
    return bkAst as () => CSTNode<any>;
};

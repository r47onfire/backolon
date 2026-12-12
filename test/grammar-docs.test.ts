import { describe, expect, test } from "bun:test";
import {
    ALL_TAGS,
    backolonGrammar,
    metaNameText,
    parseDoc,
    type Doc,
} from "../src";

describe("doc exists", () => {
    test.each(Object.entries(backolonGrammar))("%s", (name, entry) => {
        expect(entry.doc).toBeDefined();
        expect(() => parseDoc(entry.doc!, ALL_TAGS)).not.toThrow();
    });
});

describe("parents are well-formed", () => {
    const parentCache = new Map<string, string | undefined>();
    const parseCache = new Map<string, Doc>();
    test.each(Object.entries(backolonGrammar))("%s", (name, entry) => {
        const path = [name];
        for (;;) {
            const parent = parentCache.getOrInsertComputed(path[0]!, (x) => {
                const parsed = parseCache.getOrInsertComputed(
                    backolonGrammar[x]!.doc!,
                    (str) => parseDoc(str, ALL_TAGS)!,
                );
                const parentMeta = parsed.meta.find((m) => m.tag === "parent");
                return parentMeta && metaNameText(parentMeta);
            });
            if (!parent) break;
            expect(path).not.toContain(parent);
            path.unshift(parent);
        }
        // console.log(path);
    });
});

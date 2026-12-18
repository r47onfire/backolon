import { isArray, last } from "lib0/array";
import { isString } from "lib0/function";
import { stringify } from "lib0/json";
import { max } from "lib0/math";
import { keys } from "lib0/object";

/**
 * Documentation tree markup node
 *
 * - `i` = italics
 * - `b` = bold
 * - `p` = paragraph
 * - `c` = inline code
 * - `u` = unordered list (bullets)
 * - `o` = ordered list (numbers)
 * - `l` = list item
 * - `r` = reference to another function/macro
 * - `a` = external link: href, then display nodes (normal text markup, not
 *   code-styled like a reference)
 */
export type DocNode =
    | string
    | ["i", ...DocNode[]]
    | ["b", ...DocNode[]]
    | ["p", ...DocNode[]]
    | ["c", ...DocNode[]]
    | ["u", ...DocNode[]]
    | ["o", ...DocNode[]]
    | ["l", index: number | null, ...DocNode[]]
    | ["r", code: string]
    | ["r", display: string, path: string]
    | ["a", href: string, ...DocNode[]];

/** Documentation metadata tags, from header */
export interface DocMetadata {
    tag: string;
    type?: DocNode;
    name?: DocNode;
    default?: DocNode;
    flags?: string[];
    groups?: DocMetadata[];
    description?: DocNode[];
}

// TODO: rewrite this so that the parser gets the subtags, and can look at / process them

/**
 * Metadata parser that takes the lines on and after the tag and parses it into
 * a {@link DocMetadata}
 */
export type DocMetadataParser = (
    lines: string[],
    tag: string,
) => Omit<DocMetadata, "groups">;

/** Parser for a blank tag that only serves as a flag and carries no content. */
export const emptyTag: DocMetadataParser = (lines, tag) => {
    if (lines.length)
        throw new Error(
            `${stringify(tag)} tag is just a flag and should have no content (received ${stringify(lines)})`,
        );
    return { tag };
};

/**
 * Creates a {@link DocMetadataParser} that asserts that there is tag content,
 * and that the first line matches the given regex. The regex match is passed to
 * the callback, and all remaining lines (including the rest of the first line
 * if the regex didn't match all of it) are passed to {@link parseParagraphs} to
 * form the tag description.
 *
 * @param regex Regex to match on the first line. It should be anchored to the
 *   start using `^`.
 * @param process The callback that will be called on a successful match and
 *   return the partial DocMetadata.
 * @returns The new parser
 */
export const firstLineRegex = (
    regex: RegExp,
    process: (match: RegExpExecArray) => Omit<
        DocMetadata,
        "tag" | "groups" | "description" | "type" | "default"
    > & {
        type?: string;
        default?: string;
    },
): DocMetadataParser => {
    return (lines, tag) => {
        const firstLine = lines[0] ?? "",
            restLines = lines.slice(1);
        const match = regex.exec(firstLine);
        if (!match)
            throw new Error(
                lines.length
                    ? `Malformed ${stringify(tag)} tag: ${stringify(firstLine)}`
                    : `${stringify(tag)} tag requires content`,
            );
        const e = firstLine.slice(match[0].length);
        const { type, default: default_, ...rest } = process(match);
        // type and default are code expressions: parse their inline markup
        // here, once, so renderers just render the node -- a [[ref]] in one
        // links because the author wrote it, not because a word in it
        // happens to name something documented
        const code = (s: string | undefined): DocNode | undefined =>
            s === undefined ? undefined : ["c", ...parseInline(s)];
        return {
            tag,
            description: parseParagraphs(
                e.length ? [e].concat(restLines) : restLines,
            ),
            ...rest,
            type: code(type),
            default: code(default_),
        };
    };
};

/**
 * Parser for a param tag (pretty common) with the form `{type} name -
 * description` or `{type} [name=default] - description`
 */
export const paramTag: DocMetadataParser = firstLineRegex(
    /^\s*(?:\{([^}]*)\}\s*)?(?:\[([^\]=]+)=([^\]]*)\]|([^\s-]+))\s*(-\s*)?/,
    (match) => {
        const { 1: type, 2: name, 4: name2, 3: default_ } = match;
        let fullName = name2 ?? name!;
        const flags: string[] = [];
        const options = {
            "...": "rest",
            "`": "macro",
            "^": "block",
            "&": "reference",
        };
        const names = keys(options) as any as (keyof typeof options)[];
        for (; names.some((k) => fullName.startsWith(k));) {
            for (const k of names) {
                if (fullName.startsWith(k)) {
                    flags.push(options[k]);
                    fullName = fullName.slice(k.length);
                }
            }
        }
        return {
            type,
            name: fullName,
            flags,
            default: default_,
        };
    },
);

/**
 * Parser for a value/returns tag (pretty common) with the form `{type} -
 * description`
 */
export const valueWithTypeTag: DocMetadataParser = firstLineRegex(
    /^\s*(?:\{([^}]*)\}\s*)?\s*(-\s*)?/,
    (match) => {
        return {
            type: match[1],
        };
    },
);

/** Parser for a throws tag for throwing errors */
export const throwsTag: DocMetadataParser = firstLineRegex(
    /^\s*(\S+)\s*(-\s*)?/,
    (match) => {
        return {
            type: match[1],
        };
    },
);

/** Metadata parser for the func or macro tags */
export const entireFirstLineTag: DocMetadataParser = firstLineRegex(
    /^\s*(.+)$/m,
    (match) => {
        return {
            name: match[1],
        };
    },
);

/**
 * Metadata parser for the parent tag on a grammar rule: the name of the rule
 * this one nests under in the documentation's semantic tree, plus whether this
 * rule's own entry starts open or closed there. It means nothing at runtime; it
 * only organizes the docs.
 */
export const oneWordTag = (wordRegex = /()/): DocMetadataParser =>
    firstLineRegex(/^\s*(\S+)/, (match) => {
        if (!wordRegex.test(match[1]!)) throw new Error("invalid word");
        return {
            name: match[1],
        };
    });

/**
 * Parser for a tag whose one word is a reference to another documented thing (a
 * parent rule, a base class): the author writes the plain name -- no [[...]]
 * needed, and scripts can still read it back with {@link metaNameText} -- and
 * the name is stored as a reference node, so renderers link it like any other
 * reference.
 */
export const refNameTag: DocMetadataParser = firstLineRegex(
    /^\s*(\S+)/,
    (match) => {
        return {
            name: ["r", match[1]!] as DocNode,
        };
    },
);

/**
 * The plain-text name of a tag, whether it was stored as a string or as a
 * reference node. Undefined for tags with no name (or a signature name).
 */
export const metaNameText = (meta: DocMetadata): string | undefined => {
    if (typeof meta.name === "string") return meta.name;
    if (isArray(meta.name) && meta.name[0] === "r")
        return meta.name[1] as string;
    return undefined;
};

/**
 * Metadata parsers for docstrings. A docstring is summary paragraphs, then a
 * tag tree: one top-level tag for the thing itself (func/macro per overload,
 * class, value), with everything about it -- parameters, returns, errors, base
 * class, properties -- as nested tags under it. Grammar rule docstrings need no
 * such tag (being on a rule already says what they document); they carry
 * parent/operator tags organizing them for the docs instead.
 */
export const ALL_TAGS: Record<string, DocMetadataParser> = {
    // this rule is just a trampoline to rename other rules into it
    renamingtrampoline: emptyTag,
    // the rule this rule nests under in the docs tree, open or closed
    parent: refNameTag,
    // this rule is an operator; associativity and precedence parent nest
    operator: oneWordTag(/^(un|bin)ary$/),
    // how a run of an operator groups
    associativity: oneWordTag(/^(left|right|none|chain|strongRight)$/),
    // the __dunder__ this thing relates to
    protocol: oneWordTag(),
    // the rule that this gets redirected to
    renamedto: refNameTag,
    // one overload of a function or macro; its params/returns/throws nest
    func: entireFirstLineTag,
    macro: entireFirstLineTag,
    // a class; its extends/props/constructor params nest
    class: emptyTag,
    // a plain value; its props nest
    value: valueWithTypeTag,
    // the base class of a class
    extends: refNameTag,
    // code block gets a special var injected
    injected: paramTag,
    // Param of function or macro
    param: paramTag,
    // .option on a parameter
    option: paramTag,
    // param that is a variable name gets assigned this value
    receives: valueWithTypeTag,
    // Property (for object types)
    prop: paramTag,
    // errors thrown
    throws: throwsTag,
    // Returns value
    returns: valueWithTypeTag,
    // present if the function is marked as pure
    pure: emptyTag,
};

/** Parsed documentation data for something (e.g. builtin function, lambda) */
export interface Doc {
    /** Rendered header data */
    meta: DocMetadata[];
    /** Rendered body documentation data. each outer list is a single paragraph */
    body: DocNode[];
}

/** Interface for a thing that has a docstring. */
export interface HasDocstring {
    readonly doc: string;
}

/**
 * Interface for a thing that carries its own docstring. The docstring is raw
 * text in the format {@link parseDoc} parses (with whichever tag parsers apply
 * to the thing), and is `undefined` when the thing is undocumented.
 */
export interface Documented {
    readonly __doc__: string | undefined;
}

/**
 * Parse the documentation string into {@link Doc} data
 *
 * @returns The doc data, or undefined if it didn't parse right
 */
export const parseDoc = (
    docstring: string,
    parsers: Record<string, DocMetadataParser>,
): Doc | undefined => {
    docstring = docstring
        .split("\n")
        .map((s) => s.trimEnd())
        .join("\n");
    if (!docstring) return undefined;
    const lines = docstring!.split("\n");
    const { 0: meta, 1: summaryLines } = parseHeaderAndSummary(lines, parsers);
    const body = parseParagraphs(summaryLines);
    return { meta, body };
};

const enum ParagraphState {
    PARAGRAPH,
    NUMBERED_LIST,
    BULLETED_LIST,
}

/**
 * Parses the lines and creates ordered and unordered lists for groups of lines
 * with bullets or number and creates paragraphs for all other lines
 */
export const parseParagraphs = (lines: string[]): DocNode[] => {
    let state: ParagraphState = ParagraphState.PARAGRAPH;
    const items: DocNode[] = [];
    let currentList: DocNode | undefined, match: RegExpExecArray | null;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        if (line.startsWith("* ")) {
            if (state !== ParagraphState.BULLETED_LIST) {
                currentList = ["u"];
                items.push(currentList!);
            }
            (currentList as DocNode[])!.push([
                "l",
                null,
                ...parseInline(line.slice(2)),
            ]);
            state = ParagraphState.BULLETED_LIST;
        } else if ((match = /^\d*\.\s/.exec(line)) !== null) {
            if (state !== ParagraphState.NUMBERED_LIST) {
                currentList = ["o"];
                items.push(currentList!);
            }
            (currentList as DocNode[])!.push([
                "l",
                parseInt(match[0]),
                ...parseInline(line.slice(match[0].length)),
            ]);
            state = ParagraphState.NUMBERED_LIST;
        } else {
            items.push(["p", ...parseInline(line)]);
            state = ParagraphState.PARAGRAPH;
        }
    }
    return items;
};

/**
 * Parses the hiearchal metadata tags from the lines and returns the tree of
 * {@link DocMetadata} nodes as well as all the lines that were untagged or
 * tagged with `""` as the global summary
 */
export const parseHeaderAndSummary = (
    lines: string[],
    parsers: Record<string, DocMetadataParser>,
): [DocMetadata[], string[]] => {
    let currentLevel = 1;
    const tags: DocMetadata[] = [];
    const summaryLines: string[] = [];
    let currentArray = tags;
    const stack: DocMetadata[][] = [];
    let tagLinesBuffer: string[] = [];
    let firstLine: string;
    let accumulatingTagLevel = 1;
    let accumulatingTagName = "";
    const flush = () => {
        if (accumulatingTagName === "" && accumulatingTagLevel === 1) {
            summaryLines.push(...tagLinesBuffer);
            tagLinesBuffer = [];
            return;
        }
        const parser = parsers[accumulatingTagName];
        if (!parser)
            throw new Error("unknown tag " + stringify(accumulatingTagName));
        if (accumulatingTagLevel > currentLevel) {
            currentLevel++;
            if (accumulatingTagLevel !== currentLevel)
                throw new Error(
                    `can only go up one level at a time (was at level ${currentLevel - 1} but jumped up to level ${accumulatingTagLevel}): ${stringify(firstLine)}`,
                );
            const item = last(currentArray);
            stack.push(currentArray);
            currentArray = item.groups ??= [];
        } else
            while (currentLevel > accumulatingTagLevel) {
                currentArray = stack.pop()!;
                currentLevel--;
            }
        currentArray.push(parser(tagLinesBuffer, accumulatingTagName));
        tagLinesBuffer = [];
    };
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        const match = /^(\.+)(\w*)(.*)$/.exec(line);
        if (!match) {
            tagLinesBuffer.push(line);
            continue;
        }
        flush();
        const dots = match[1]!,
            tag = match[2]!,
            rest = match[3]!;
        firstLine = line;
        accumulatingTagLevel = dots.length;
        accumulatingTagName = tag;
        const trimmed = rest.trimStart();
        if (trimmed) tagLinesBuffer.push(trimmed);
    }
    flush();
    return [tags, summaryLines];
};

/**
 * Parses the inline markup of a single line into {@link DocNode}s. Supports
 * `**bold**`, `*italic*`, wiki-style `''code''` (a single `'` is literal, so
 * apostrophes are fine, and a backtick is literal too since they are used for
 * macro parameters, as in `` `name ``), `[[reference]]`s (optionally
 * `[[display#path]]`, where path is a full dotted anchor like
 * `core:builtins.__grammar__.while`), and Markdown-style external links
 * `[display](url)` -- the display is itself inline markup, rendered as normal
 * text rather than code like a reference. A backslash escapes the following
 * character so it is treated as literal text. Parentheses in a link URL may
 * nest if balanced; an unbalanced one should be percent-encoded (`%28`/`%29`),
 * as should `]]` in a reference path (`%5D%5D`).
 */
export const parseInline = (s: string): DocNode[] => {
    const root = [0] as any as DocNode[];
    const stack: DocNode[][] = [root];
    let i = 0;

    const pushText = (t: string) => {
        if (t) {
            const a = last(stack);
            if (a.length < 2 || !isString(last(a))) {
                a.push(t);
            } else {
                a.push(a.pop() + t);
            }
        }
    };
    const startNode = (
        t: Exclude<Exclude<DocNode, string>[0], "r" | "l" | "a">,
    ) => {
        const n: DocNode = [t];
        last(stack)!.push(n);
        stack.push(n as DocNode[]);
    };

    while (i < s.length) {
        // escaped character
        if (s.startsWith("\\", i)) {
            pushText(s[i + 1]!);
            i += 2;
            continue;
        }
        // [[ref]]
        // [[display#path]]
        if (s.startsWith("[[", i)) {
            const j = s.indexOf("]]", i);
            if (j !== -1) {
                const full = s.slice(i + 2, j);
                const match = /^(.+?)#(.+)$/.exec(full);
                if (!match) last(stack).push(["r", full]);
                else last(stack).push(["r", match[1]!, match[2]!]);
                i = j + 2;
                continue;
            }
        }
        // [display](url) external link
        // (but also ignore normal brackets in the text)
        if (s.startsWith("[", i)) {
            let j = i + 1;
            while (j < s.length && s[j] !== "]") {
                if (s[j] === "\\") j++;
                j++;
            }
            if (j > i + 1 && s[j + 1] === "(") {
                let depth = 1,
                    k = j + 2;
                while (k < s.length && depth > 0) {
                    if (s[k] === "\\") k++;
                    else if (s[k] === "(") depth++;
                    else if (s[k] === ")") depth--;
                    k++;
                }
                const url = s.slice(j + 2, k - 1);
                if (depth === 0 && url && !/\s/.test(url)) {
                    last(stack).push([
                        "a",
                        url.replace(/\\([()\\])/g, "$1"),
                        ...parseInline(s.slice(i + 1, j)),
                    ]);
                    i = k;
                    continue;
                }
            }
        }
        // **bold**
        if (s.startsWith("**", i)) {
            const top = last(stack)! as DocNode;
            if (isArray(top) && top[0] === "b") stack.pop();
            else startNode("b");
            i += 2;
            continue;
        }
        // *italic*
        if (s.startsWith("*", i)) {
            const top = last(stack)! as DocNode;
            if (isArray(top) && top[0] === "i") stack.pop();
            else startNode("i");
            i++;
            continue;
        }
        // ''code'' (wiki-style; a lone ' is an apostrophe, a backtick is a
        // macro parameter marker -- both literal)
        if (s.startsWith("''", i)) {
            const top = last(stack)! as DocNode;
            if (isArray(top) && top[0] === "c") stack.pop();
            else startNode("c");
            i += 2;
            continue;
        }
        // plain text to next delimiter
        const next = s.slice(i).search(/(\*\*|[*[\\]|'')/);
        const end = next === -1 ? s.length : i + max(next, 1);
        pushText(s.slice(i, end));
        i = end;
    }
    return root.slice(1) as DocNode[];
};

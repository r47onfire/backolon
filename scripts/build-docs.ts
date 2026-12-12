import { isArray } from "lib0/array";
import type { Doc, DocMetadata, DocNode } from "../src";
import type { DocsData, MemberDocs, RuleDocs } from "./doc-extract";

const e = Bun.escapeHTML;

/** Anchor id for a module member, e.g. "core-builtins-import". */
const memberId = (moduleName: string, memberName: string) =>
    `${moduleName.replace(/[^a-z0-9]+/gi, "-")}-${memberName}`;
/** Anchor id for a grammar rule, e.g. "grammar-while". */
const ruleId = (ruleName: string) => `grammar-${ruleName}`;

/**
 * Resolves [[references]] in docstrings to anchors: a bare name finds a module
 * member first, then a grammar rule; [[display#group:path]] names the group
 * explicitly ("grammar" or a module name).
 */
class RefIndex {
    #byName = new Map<string, string>();
    constructor(docs: DocsData) {
        for (const rule of docs.grammar)
            this.#byName.set(rule.name, `#${ruleId(rule.name)}`);
        for (const mod of docs.modules)
            for (const member of mod.members)
                this.#byName.set(
                    member.name,
                    `#${memberId(mod.name, member.name)}`,
                );
    }
    resolve(display: string, group: string | undefined, path: string) {
        if (/^https?:/.test(path)) return path;
        if (group === undefined && path === display)
            return this.#byName.get(path);
        if (group === "grammar") return `#${ruleId(path)}`;
        if (group) return `#${memberId(group, path)}`;
        return this.#byName.get(path);
    }
}

function renderNode(node: DocNode, refs: RefIndex): string {
    if (typeof node === "string") return e(node);
    const [kind, ...rest] = node;
    const simple = (items: any[]) =>
        items.map((n) => renderNode(n as DocNode, refs)).join("");
    const single = (tag: string) => `<${tag}>${simple(rest)}</${tag}>`;
    switch (kind) {
        case "p":
            return single("p");
        case "i":
            return single("em");
        case "b":
            return single("strong");
        case "c":
            return single("code");
        case "u":
            return single("ul");
        case "o":
            return single("ol");
        case "l": {
            const [index, ...items] = rest;
            return `<li${index !== undefined ? ` value="${index}"` : ""}>${simple(items)}</li>`;
        }
        case "r": {
            const [display, group, path] = rest as [
                string,
                string | undefined,
                string | undefined,
            ];
            const href = refs.resolve(display, group, path ?? display);
            if (!href) return `<code>${e(display)}</code>`;
            return `<a href="${e(href)}"${
                /^https?:/.test(href) ? ' target="_blank"' : ""
            }><code>${e(display)}</code></a>`;
        }
    }
}

const renderBody = (doc: Doc, refs: RefIndex) =>
    doc.body.map((node) => renderNode(node, refs)).join("");

/**
 * A name or type from a tag, in monospace, linked when it names a documented
 * member or rule. The renderer does not know what the tag means; it only knows
 * a name that resolves is worth linking.
 */
function renderNameThing(text: string, refs: RefIndex): string {
    return `<code>${text.replaceAll(/\w+/g, (match: string) => {
        const href = refs.resolve(match, undefined, match);
        return href ? `<a href="${e(href)}">${e(match)}</a>` : e(match);
    })}</code>`;
}

/** Dumb meta tag renderer */
function renderSingleMeta(meta: DocMetadata, refs: RefIndex): string {
    let head = [`<strong class="tag-name">${e(meta.tag)}</strong>`];
    if (typeof meta.name === "string" && meta.name)
        head[0] += " " + renderNameThing(meta.name, refs);
    else if (isArray(meta.name))
        // a func/macro signature: a paragraph of code nodes, one per overload
        head.push(
            " " +
                (meta.name as DocNode[])
                    .slice(1)
                    .map((sig) => renderNode(sig as DocNode, refs))
                    .join(" | "),
        );
    for (const flag of meta.flags ?? [])
        head[0] += `<span class="doc-chip">${e(flag)}</span>`;
    if (meta.type)
        head.push(
            `<span class="tag-annotation">type: </span>${renderNameThing(meta.type, refs)}`,
        );
    if (meta.default !== undefined)
        head.push(
            `<span class="tag-annotation">default: </span><code>${e(meta.default)}</code>`,
        );
    const description = (meta.description ?? [])
        .map((node) => renderNode(node, refs))
        .join("");
    const children = (meta.groups ?? [])
        .map((group) => renderSingleMeta(group, refs))
        .join("");
    return (
        `<div class="doc-tag">${head.map((h) => `<div class="doc-tag-head">${h}</div>`).join("")}` +
        description +
        (children ? `<div class="doc-tag-children">${children}</div>` : "") +
        "</div>"
    );
}

const renderAllMeta = (doc: Doc, refs: RefIndex) =>
    doc.meta.map((meta) => renderSingleMeta(meta, refs)).join("");

/** Which sidebar badge a member gets, from its docstring's top tag. */
function memberKind(doc: Doc): string {
    const tag = doc.meta[0]?.tag;
    if (tag === "func" || tag === "macro") return "function";
    if (tag === "class") return "class";
    return "value";
}

function renderMember(
    moduleName: string,
    member: MemberDocs,
    refs: RefIndex,
): string {
    return [
        `<div class="api-item ${memberKind(member.doc)}" id="${memberId(moduleName, member.name)}">`,
        `<h3 class="api-signature"><code>${e(member.name)}</code></h3>`,
        renderBody(member.doc, refs),
        renderAllMeta(member.doc, refs),
        "</div>",
    ].join("");
}

function renderRule(rule: RuleDocs, refs: RefIndex): string {
    // the one piece of derived (not docstring) data: a terminal's fixed
    // text, read off its definition
    const terminal = rule.terminal
        ? `<div class="api-info">Matches ${rule.terminal
              .map((t) => `<code>${e(JSON.stringify(t).slice(1, -1))}</code>`)
              .join(" | ")}</div>`
        : "";
    return [
        `<div class="api-item syntax" id="${ruleId(rule.name)}">`,
        `<h3 class="api-signature"><code>${e(rule.name)}</code></h3>`,
        renderBody(rule.doc, refs),
        terminal,
        renderAllMeta(rule.doc, refs),
        "</div>",
    ].join("");
}

/** The grammar sidebar tree, nested by .parent. */
function renderRuleTree(rules: RuleDocs[]): string {
    const children = new Map<string | undefined, RuleDocs[]>();
    for (const rule of rules) {
        const siblings = children.get(rule.parent) ?? [];
        siblings.push(rule);
        children.set(rule.parent, siblings);
    }
    const render = (parent: string | undefined, depth: number): string =>
        (children.get(parent) ?? [])
            .map((rule) => {
                const link = `<a class="nav-entry syntax" href="#${ruleId(rule.name)}">${e(rule.name)}</a>`;
                const c = render(rule.name, depth + 1);
                if (!c) return link;
                return `<details${depth < 2 ? " open" : ""}><summary>${link}</summary>${c}</details>`;
            })
            .join("");
    return render(undefined, 0);
}

export function docsToHTML(docs: DocsData) {
    const refs = new RefIndex(docs);
    const moduleAnchor = (name: string) =>
        `module-${name.replace(/[^a-z0-9]+/gi, "-")}`;
    // the grammar is builtin, so it nests under the builtins module
    const grammarIn = (modName: string) => modName === "core:builtins";

    let sidebar = "";
    for (const mod of docs.modules) {
        sidebar += `<details open><summary><a href="#${moduleAnchor(mod.name)}">${e(mod.name)}</a></summary>`;
        for (const member of mod.members)
            sidebar += `<a class="nav-entry ${memberKind(member.doc)}" href="#${memberId(mod.name, member.name)}">${e(member.name)}</a>`;
        if (grammarIn(mod.name)) {
            sidebar += `<details open><summary><a href="#grammar">Grammar</a></summary>`;
            sidebar += renderRuleTree(docs.grammar);
            sidebar += "</details>";
        }
        sidebar += "</details>";
    }

    let html = "";
    for (const mod of docs.modules) {
        html += `<section class="api-section"><h2 id="${moduleAnchor(mod.name)}"><code>${e(mod.name)}</code></h2>`;
        for (const member of mod.members)
            html += renderMember(mod.name, member, refs);
        if (grammarIn(mod.name)) {
            html += `<h3 id="grammar">Grammar</h3>`;
            for (const rule of docs.grammar) html += renderRule(rule, refs);
        }
        html += "</section>";
    }

    return { html, sidebar };
}

import { isArray } from "lib0/array";
import { numberValue, type Doc, type DocMetadata, type DocNode } from "../src";
import type { DocsData, MemberDocs, RuleDocs } from "./doc-extract";

const e = Bun.escapeHTML;

/** Anchor id for a module member, e.g. "core:builtins.import". */
const memberId = (moduleName: string, memberName: string) =>
    `${moduleName}.${memberName}`;
/**
 * Anchor id for a grammar rule, under the module whose patches define it,
 * e.g. "core:builtins.__grammar__.while" or
 * "core:grammar.__grammar__.metagrammar_primary".
 */
const ruleId = (rule: RuleDocs) => `${rule.module}.__grammar__.${rule.name}`;

/**
 * Resolves [[references]] in docstrings to anchors. Everything documented has a
 * universally unique dotted path (module.member, or
 * core:builtins.**grammar**.rule for grammar rules), so a reference is either a
 * bare name -- module member first, then grammar rule -- or the full path after
 * a #: [[display#core:builtins.**grammar**.while]].
 */
class RefIndex {
    #byName = new Map<string, string>();
    #anchors = new Set<string>();
    constructor(docs: DocsData) {
        for (const mod of docs.modules)
            for (const rule of mod.rules) {
                this.#byName.set(rule.name, `#${ruleId(rule)}`);
                this.#anchors.add(ruleId(rule));
            }
        for (const mod of docs.modules) {
            this.#anchors.add(mod.name);
            for (const member of mod.members) {
                this.#byName.set(
                    member.name,
                    `#${memberId(mod.name, member.name)}`,
                );
                this.#anchors.add(memberId(mod.name, member.name));
            }
        }
    }
    resolve(path: string): string {
        if (this.#anchors.has(path)) return `#${path}`;
        if (!this.#byName.has(path)) throw new Error("Unknown name " + path);
        return this.#byName.get(path)!;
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
        case "a": {
            const [href, ...display] = rest as [string, ...DocNode[]];
            return `<a href="${e(href)}" target="_blank">${simple(display)}</a>`;
        }
        case "r": {
            const [display, path] = rest as [string, string | undefined];
            const href = refs.resolve(path ?? display);
            if (!href)
                return `<a class="redlink"><code>${e(display)}</code></a>`;
            return `<a href="${e(href)}"><code>${e(display)}</code></a>`;
        }
    }
}

const renderBody = (doc: Doc, refs: RefIndex) =>
    doc.body.map((node) => renderNode(node, refs)).join("");

/** Dumb meta tag renderer */
function renderSingleMeta(meta: DocMetadata, refs: RefIndex): string {
    let head = [`<strong class="tag-name">${e(meta.tag)}</strong>`];
    if (typeof meta.name === "string" && meta.name)
        head[0] += " " + renderNode(meta.name, refs);
    else if (isArray(meta.name) && meta.name[0] === "r")
        // a reference-valued name (parent, renamedto, extends)
        head[0] += " " + renderNode(meta.name as DocNode, refs);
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
            `<span class="tag-annotation">type: </span>${renderNode(meta.type, refs)}`,
        );
    if (meta.default !== undefined)
        head.push(
            `<span class="tag-annotation">default: </span>${renderNode(meta.default, refs)}`,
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
    const patches = rule.patches.length
        ? `<div class="api-info">Grammar patches:<ul>${rule.patches
              .map((patch) => `<li><code>${e(patch)}</code></li>`)
              .join("")}</ul></div>`
        : "";
    const owner =
        rule.module !== "core:builtins"
            ? `<div class="api-info">Registered by <code>${e(rule.module)}</code> as a grammar patch.</div>`
            : "";
    return [
        `<div class="api-item syntax" id="${ruleId(rule)}">`,
        `<h3 class="api-signature"><code>${e(rule.name)}</code></h3>`,
        renderBody(rule.doc, refs),
        owner,
        terminal,
        patches,
        renderAllMeta(rule.doc, refs),
        "</div>",
    ].join("");
}

/** The grammar sidebar tree, nested by .parent. */
function renderRuleTree(rules: RuleDocs[]): string {
    const names = new Set(rules.map((r) => r.name));
    const children = new Map<string | undefined, RuleDocs[]>();
    for (const rule of rules) {
        const parent =
            rule.parent !== undefined && names.has(rule.parent)
                ? rule.parent
                : undefined;
        const siblings = children.get(parent) ?? [];
        siblings.push(rule);
        children.set(parent, siblings);
    }
    const render = (parent: string | undefined, depth: number): string =>
        (children.get(parent) ?? [])
            .map((rule) => {
                const link = `<a class="nav-entry syntax" href="#${ruleId(rule)}">${e(rule.name)}</a>`;
                const c = render(rule.name, depth + 1);
                if (!c) return link;
                return `<details${depth < 2 ? " open" : ""}><summary>${link}</summary>${c}</details>`;
            })
            .join("");
    return render(undefined, 0);
}

const keyToComparator =
    <T>(f: (x: T) => any): ((a: T, b: T) => number) =>
    (a, b) => {
        const ak = f(a);
        const bk = f(b);
        return ak > bk ? 1 : ak < bk ? -1 : 0;
    };
const byName = keyToComparator<{ name: string }>((a) => a.name);

export function docsToHTML(docs: DocsData) {
    const refs = new RefIndex(docs);
    const moduleAnchor = (name: string) => name;

    let sidebar = "";
    for (const mod of docs.modules.toSorted(byName)) {
        sidebar += `<details open><summary><a href="#${moduleAnchor(mod.name)}">${e(mod.name)}</a></summary>`;
        for (const member of mod.members.toSorted(byName))
            sidebar += `<a class="nav-entry ${memberKind(member.doc)}" href="#${memberId(mod.name, member.name)}">${e(member.name)}</a>`;
        // the module's own syntax rules, yellow entries beside its members
        sidebar += renderRuleTree(mod.rules);
        sidebar += "</details>";
    }

    let html = "";
    for (const mod of docs.modules.toSorted(byName)) {
        html += `<section class="api-section"><h2 id="${moduleAnchor(mod.name)}"><code>${e(mod.name)}</code></h2>`;
        for (const member of mod.members.toSorted(byName))
            html += renderMember(mod.name, member, refs);
        if (mod.patches.length) {
            html += `<h3>Grammar patches</h3><ul>${mod.patches
                .map(
                    (patch) =>
                        `<li><code>${e(patch.summary)}</code></li>`, 
                )
                .join("")}</ul>`;
        }
        for (const rule of mod.rules.toSorted(byName))
            html += renderRule(rule, refs);
        html += "</section>";
    }

    return { html, sidebar };
}

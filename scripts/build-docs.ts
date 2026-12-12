import type { Doc, DocMetadata, DocNode } from "../src/doc";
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
        if (group === undefined && path === display)
            return this.#byName.get(path);
        if (/^https?:$/.test(group ?? "")) return `${group}:${path}`;
        if (group === "grammar") return `#${ruleId(path)}`;
        if (group) return `#${memberId(group, path)}`;
        return this.#byName.get(path);
    }
}

function renderNode(node: DocNode, refs: RefIndex): string {
    if (typeof node === "string") return e(node);
    const [kind, ...rest] = node;
    const simple = (items: any[]) => items.map((n) => renderNode(n as DocNode, refs)).join("");
    const single =(tag: string) => `<${tag}>${simple(rest)}</${tag}>`;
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
            return href
                ? `<a href="${e(href)}"><code>${e(display)}</code></a>`
                : `<code>${e(display)}</code>`;
        }
    }
}

const renderBody = (doc: Doc, refs: RefIndex) =>
    doc.body.map((node) => renderNode(node, refs)).join("");

const renderDescription = (meta: DocMetadata, refs: RefIndex) => {
    const description = meta.description ?? [];
    // a lone paragraph renders inline, so param lists stay one line each
    if (description.length === 1 && description[0]![0] === "p")
        return (
            " - " +
            (description[0] as DocNode[])
                .slice(1)
                .map((node) => renderNode(node as DocNode, refs))
                .join("")
        );
    return description.map((node) => renderNode(node, refs)).join("");
};

/** A param-like tag (param/option/prop/injected) as a list item. */
function renderParam(meta: DocMetadata, refs: RefIndex): string {
    const flags = meta.flags ?? [];
    const name =
        (flags.includes("rest") ? "..." : "") +
        (flags.includes("macro") ? "`" : "") +
        (flags.includes("block") ? "^" : "") +
        (meta.name as string);
    const type = meta.type ? ` <code>${e(meta.type)}</code>` : "";
    const def =
        meta.default !== undefined ? ` = <code>${e(meta.default)}</code>` : "";
    const kind = meta.tag === "injected" ? " (injected)" : "";
    return `<li><span class="api-param-name">${e(name)}</span>${type}${def}${kind}${renderDescription(meta, refs)}</li>`;
}

const paramList = (metas: DocMetadata[], refs: RefIndex) =>
    metas.length
        ? `<ul>${metas.map((m) => renderParam(m, refs)).join("")}</ul>`
        : "";

/** The structured part of a member's docstring: overloads, class, value. */
function renderMemberMeta(doc: Doc, refs: RefIndex): string {
    let html = "";
    for (const meta of doc.meta) {
        const groups = meta.groups ?? [];
        if (meta.tag === "func" || meta.tag === "macro") {
            const signatures = ((meta.name as DocNode[]).slice(1) as DocNode[])
                .map((sig) => renderNode(sig, refs))
                .join(" | ");
            html += `<div class="api-info"><strong class="api-signature">${signatures}</strong>`;
            html += paramList(
                groups.filter((g) =>
                    ["param", "option", "injected"].includes(g.tag),
                ),
                refs,
            );
            for (const g of groups) {
                if (g.tag === "returns")
                    html += `<p>Returns${g.type ? ` <code>${e(g.type)}</code>` : ""}${renderDescription(g, refs)}</p>`;
                else if (g.tag === "receives")
                    html += `<p>Receives${g.type ? ` <code>${e(g.type)}</code>` : ""}${renderDescription(g, refs)}</p>`;
                else if (g.tag === "throws") {
                    const href = refs.resolve(g.type!, undefined, g.type!);
                    const name = href
                        ? `<a href="${e(href)}"><code>${e(g.type!)}</code></a>`
                        : `<code>${e(g.type!)}</code>`;
                    html += `<p>Throws ${name}${renderDescription(g, refs)}</p>`;
                } else if (g.tag === "pure") html += `<p><em>Pure.</em></p>`;
            }
            html += "</div>";
        } else if (meta.tag === "class") {
            const ext = groups.find((g) => g.tag === "extends");
            if (ext) {
                const href = refs.resolve(
                    ext.name as string,
                    undefined,
                    ext.name as string,
                );
                const name = href
                    ? `<a href="${e(href)}"><code>${e(ext.name as string)}</code></a>`
                    : `<code>${e(ext.name as string)}</code>`;
                html += `<div class="api-info">Extends ${name}</div>`;
            }
            html += paramList(
                groups.filter((g) => g.tag === "prop" || g.tag === "param"),
                refs,
            );
        } else if (meta.tag === "value") {
            if (meta.type)
                html += `<div class="api-info">Type: <code>${e(meta.type)}</code></div>`;
            html += paramList(
                groups.filter((g) => g.tag === "prop"),
                refs,
            );
        }
    }
    return html;
}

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
        `<div class="api-item" id="${memberId(moduleName, member.name)}">`,
        `<h3 class="api-signature"><code>${e(member.name)}</code></h3>`,
        renderBody(member.doc, refs),
        renderMemberMeta(member.doc, refs),
        "</div>",
    ].join("");
}

/** The structured part of a rule's docstring: operator/protocol/renaming. */
function renderRuleMeta(rule: RuleDocs): string {
    const bits: string[] = [];
    if (rule.terminal)
        bits.push(
            `Matches ${rule.terminal.map((t) => `<code>${e(JSON.stringify(t).slice(1, -1))}</code>`).join(" | ")}`,
        );
    for (const meta of rule.doc.meta) {
        if (meta.tag === "operator") {
            const assoc = meta.groups?.find(
                (g) => g.tag === "associativity",
            )?.name;
            const prec = meta.groups?.find((g) => g.tag === "parent")?.name as
                string | undefined;
            bits.push(
                `${meta.name} operator${assoc ? `, ${assoc}-associative` : ""}` +
                    (prec
                        ? `, binds looser than <a href="#${ruleId(prec)}"><code>${e(prec)}</code></a>`
                        : ""),
            );
        } else if (meta.tag === "protocol") {
            bits.push(`Protocol: <code>__${e(meta.name as string)}__</code>`);
        } else if (meta.tag === "renamedto") {
            bits.push(
                `Parses as <a href="#${ruleId(meta.name as string)}"><code>${e(meta.name as string)}</code></a>`,
            );
        } else if (meta.tag === "renamingtrampoline") {
            bits.push("Node type other forms rename into");
        }
    }
    if (rule.parent)
        bits.push(
            `Part of <a href="#${ruleId(rule.parent)}"><code>${e(rule.parent)}</code></a>`,
        );
    return bits.length
        ? `<ul class="api-info">${bits.map((i) => `<li>${i}</li>`).join("")}</ul>`
        : "";
}

function renderRule(rule: RuleDocs, refs: RefIndex): string {
    return [
        `<div class="api-item" id="${ruleId(rule.name)}">`,
        `<h3 class="api-signature"><code>${e(rule.name)}</code></h3>`,
        renderBody(rule.doc, refs),
        renderRuleMeta(rule),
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

    let sidebar = "<h2>Modules</h2>";
    for (const mod of docs.modules) {
        sidebar += `<details open><summary><a href="#module-${e(mod.name.replace(/[^a-z0-9]+/gi, "-"))}">${e(mod.name)}</a></summary>`;
        for (const member of mod.members)
            sidebar += `<a class="nav-entry ${memberKind(member.doc)}" href="#${memberId(mod.name, member.name)}">${e(member.name)}</a>`;
        sidebar += "</details>";
    }
    sidebar += `<h2><a href="#grammar">Grammar</a></h2>`;
    sidebar += renderRuleTree(docs.grammar);

    let html = "<h2>Modules</h2>";
    for (const mod of docs.modules) {
        html += `<section class="api-section"><h3 id="module-${e(mod.name.replace(/[^a-z0-9]+/gi, "-"))}"><code>${e(mod.name)}</code></h3>`;
        for (const member of mod.members)
            html += renderMember(mod.name, member, refs);
        html += "</section>";
    }
    html += `<h2 id="grammar">Grammar</h2>`;
    html += `<section class="api-section">`;
    for (const rule of docs.grammar) html += renderRule(rule, refs);
    html += "</section>";

    return { html, sidebar };
}

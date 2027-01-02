import { CSTNode, type Span } from "@r47onfire/nebula";
import { BTypeError } from "../errors/classes";
import {
    Builtin,
    NativelyCallable,
    NO_ARGS_SIG,
    type Signature,
} from "../obj/builtin_function";
import { type Identifier, objectEntries, prototypeDefaults } from "../utils";
import { Context } from "./context";
import { Env } from "./env";
import { handleError } from "./trycatch";
import type { TaskGen } from "./vm";

/**
 * The values an unquote spliced into a template's form, keyed by the synthetic
 * form that stands for each one. CST nodes are frozen, so the value cannot live
 * on the node itself.
 */
const formValues = new WeakMap<CSTNode<any>, any>();

/**
 * A synthetic form (type `value`) that evaluates to a fixed value: how the
 * result of an unquote is embedded in a template's form.
 */
export const makeValueForm = (span: Span, value: any): CSTNode<any> => {
    const node = new CSTNode(span, "value", []);
    formValues.set(node, value);
    return node;
};

/** The value a synthetic `value` form stands for. */
export const formValue = (node: CSTNode<any>): any => formValues.get(node);

const showValue = (value: any): string =>
    value === undefined
        ? "undefined"
        : value === null
          ? "null"
          : typeof value === "string"
            ? `"${["\\\\\\", '"\\"', "\n\\n", "\r\\r", "\t\\t"].reduce((a, x) => a.replaceAll(x[0]!, x.slice(1)), value)}"`
            : String(value);

/** The operator each binary form's type stands for, from the grammar. */
const BINARY_OPS: Readonly<Record<string, string>> = {
    add: "+",
    sub: "-",
    mul: "*",
    div: "/",
    mod: "%",
    pow: "**",
    bitwise_and: "&",
    bitwise_or: "|",
    bitwise_xor: "^",
    shift_left: "<<",
    shift_right: ">>",
    needle_in_haystack: "in",
    haystack_has_needle: "has",
    logical_and: "&&",
    logical_or: "||",
    normal_pipe: "|>",
    filter_pipe: "|?>",
    map_pipe: "|*>",
};

/** The operator each comparison form's middle node stands for. */
const COMPARISON_OPS: Readonly<Record<string, string>> = {
    equal: "==",
    not_equal: "!=",
    less: "<",
    lte: "<=",
    greater: ">",
    gte: ">=",
};

/** The operator each prefix form's type stands for, from the grammar. */
const PREFIX_OPS: Readonly<Record<string, string>> = {
    negate: "-",
    abs: "+",
    not: "!",
    bit_not: "~",
    length: "#",
    rich_collection: "%",
    ref: "&",
    deref: "*",
    lazy: "^",
    special: "@",
    quote: "`",
    unquote: "$",
    unquote_splicing: "$.",
};

/** TODO: reconstruct this from the grammar. */
export const showForm = (node: CSTNode<any>): string => {
    if (formValues.has(node)) return showValue(formValues.get(node));
    const type = node.type ?? "";
    const c = node.children;
    if (type in BINARY_OPS)
        return `${showForm(c[0]!)} ${BINARY_OPS[type]} ${showForm(c[1]!)}`;
    if (type === "comparison")
        return `${showForm(c[0]!)} ${COMPARISON_OPS[c[1]!.type ?? ""] ?? "?"} ${showForm(c[2]!)}`;
    if (type === "reduce_pipe")
        return `${showForm(c[0]!)} |+>[${showForm(c[1]!)}] ${showForm(c[2]!)}`;
    if (type in PREFIX_OPS) return PREFIX_OPS[type] + showForm(c[0]!);
    switch (type) {
        case "exprs":
        case "body_exprs":
            return c.map(showForm).join("; ");
        case "args":
            return c.map(showForm).join(", ");
        case "call": {
            const { 0: head, 1: args } = c;
            return (
                showForm(head!) +
                "(" +
                args!.children.map(showForm).join(", ") +
                ")"
            );
        }
        case "kw":
            return `${showForm(c[0]!)}: ${showForm(c[1]!)}`;
        case "collection":
            return "[" + c.map(showForm).join(", ") + "]";
        case "quasiquote":
            return "{" + c.map(showForm).join("; ") + "}";
        case "par_exp":
            return "(" + showForm(c[0]!) + ")";
        case "normal_assign":
            return `${showForm(c[0]!)} = ${showForm(c[1]!)}`;
        case "assign_rev":
            return `${showForm(c[0]!)} -> ${showForm(c[1]!)}`;
        case "let":
            return "let " + c.map(showForm).join(" ");
        case "simple_let":
            return c.map(showForm).join("");
        case "let_bindings":
            return c.map(showForm).join(", ");
        case "if": {
            const { 0: cond, 1: ifElse } = c;
            const { 0: then, 1: els } = ifElse!.children;
            return (
                `if ${showForm(cond!)} then ${showForm(then!)}` +
                (els ? ` else ${showForm(els)}` : "") +
                " end"
            );
        }
        case "fn": {
            const { 0: params, 1: body } = c;
            return `fn(${showForm(params!)}) ${showForm(body!)} end`;
        }
        case "i_string":
            return '"' + c.map(showForm).join("") + '"';
        case "i_body":
            return c
                .map((part) =>
                    part.text !== null
                        ? part.text
                        : "\\(" + showForm(part) + ")",
                )
                .join("");
        case "r_string":
            return "'" + showForm(c[0]!) + "'";
        default: {
            // A leaf chain (a name, a number, a string part) prints as its
            // text; anything else prints as its children in sequence.
            let n = node;
            while (n.children.length === 1) n = n.children[0]!;
            if (n.children.length === 0) return n.text ?? "";
            return c.map(showForm).join(" ");
        }
    }
};

export const BLOCK_SIG: Signature<[], "injected", [], never> = {
    byName: { injected: { kind: "normal" } },
    head: [],
    posRest: "injected",
    tail: [],
};

/**
 * Wraps one or more unevaluated forms as a block: a callable that evaluates
 * them in order, in the environment they were written in, and returns the last
 * one's value.
 */
export class Block extends NativelyCallable<typeof BLOCK_SIG, any> {
    constructor(
        readonly forms: CSTNode<any>[],
        readonly env: Env,
        doc?: string,
    ) {
        super(BLOCK_SIG, doc);
    }
    *run(ctx: Context, _: any, { 0: injected = [] }: [any[]]): TaskGen<any> {
        let env = this.env;
        if (injected.length > 0) {
            const newscope = new Map<Identifier, any>();
            for (let i = 0; i < injected.length; i++) {
                let item = injected[i];
                for (;;) {
                    if (item instanceof Map) {
                        for (const { 0: key, 1: value } of item.entries())
                            newscope.set(key, value);
                        break;
                    } else if (typeof item === "object" && item !== null) {
                        const e = objectEntries(
                            item as Record<Identifier, any>,
                        );
                        for (let j = 0; j < e.length; j++)
                            newscope.set(e[j]![0], e[j]![1]);
                        break;
                    } else {
                        item = yield* handleError(
                            ctx,
                            new BTypeError("backolon.block.not_a_mapping"),
                        );
                    }
                }
            }
            if (newscope.size > 0) env = new Env([env], newscope);
        }
        let result: any = null;
        const newEnv = ctx.setScope(env).setMode(null);
        for (const form of this.forms) {
            result = yield* ctx.task.eval(form, newEnv, []);
        }
        return result;
    }
    declare __str__: Builtin<typeof NO_ARGS_SIG, string>;
    static {
        prototypeDefaults(this, {
            __str__: new Builtin(function (this: Block) {
                return this.toString();
            }, NO_ARGS_SIG),
        });
    }
    override toString(): string {
        return "(" + this.forms.map(showForm).join("; ") + ")";
    }
}

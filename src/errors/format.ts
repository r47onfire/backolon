import { identifierNameHelper } from "../utils";
import { StackEntryKind, StackTreeNode } from "./compress";

export const nameStackEntryKind = (item: StackTreeNode & { leaf: true }) => {
    switch (item.kind) {
        case StackEntryKind.SYNTAX:
            return "syntax" + identifierNameHelper(item.name, " in ");
        case StackEntryKind.FUNCTION:
            return identifierNameHelper(item.name ?? "<anonymous>", "");
        case StackEntryKind.MACRO_EXPANSION_RESULT:
            return `<macro${identifierNameHelper(item.name ?? "???")}>`;
        case StackEntryKind.PARAMETER:
            return "parameter" + identifierNameHelper(item.name);
        case StackEntryKind.CONTROL_FLOW:
            return identifierNameHelper(item.name, "");
        default:
            throw new Error("unknown stack entry kind " + item.kind);
    }
};

/**
 * Formats a stack tree as a compact string representation
 *
 * @param nodes The compressed stack tree nodes
 * @returns A formatted string like "foo <- bar <- (baz * 3) <- qux"
 */
export const formatStackTraceCompact = (
    nodes: readonly StackTreeNode[],
    joiner = "<-",
): string => {
    return nodes
        .map((item): string => {
            if (item.leaf) {
                return nameStackEntryKind(item);
            }
            return `(${formatStackTraceCompact(item.children, joiner)} * ${item.count})`;
        })
        .join(joiner);
};

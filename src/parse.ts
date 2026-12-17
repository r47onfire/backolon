import {
    CSTNode,
    Grammar,
    Memo,
    PathologicalError,
    ParseOptions,
    parseToCST,
} from "@r47onfire/nebula";
import { BSyntaxError } from "./errors";

/**
 * Parse Backolon source (with the given, possibly patched, grammar) into a CST.
 * This is {@link parseToCST} but translating a {@link PathologicalError} into a
 * {@link BSyntaxError} carrying the budget message. Ordinary syntax errors still
 * come back as BAD nodes in the CST, to be raised when evaluation reaches
 * them.
 */
export const parseBackolon = <R extends string>(
    text: string,
    filename: Readonly<URL>,
    startIndex: number,
    startRule: R,
    grammar: Grammar<R>,
    recoverNodeType: R,
    errorType: R = "BAD" as any,
    memo: Memo<R> = {},
    options?: ParseOptions,
): CSTNode<R> => {
    try {
        return parseToCST(
            text,
            filename,
            startIndex,
            startRule,
            grammar,
            recoverNodeType,
            errorType,
            memo,
            undefined,
            options,
        );
    } catch (e) {
        if (e instanceof PathologicalError)
            throw new BSyntaxError(
                "backolon.syntax.fatal",
                [
                    e.message,
                    new CSTNode(
                        e.span,
                        errorType,
                        [],
                        false,
                        null,
                        text.slice(e.span.begin, e.span.end),
                    ),
                ],
                undefined,
                [],
                { cause: e },
            );
        throw e;
    }
};

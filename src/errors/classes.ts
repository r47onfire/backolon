import { LinkedList, LinkedList_toArray } from "@r47onfire/game-math";
import { freeze } from "lib0/object";
import { objectEntries } from "../utils";
import { compressStackTree, StackTreeNode } from "./compress";
import { formatStackTraceCompact } from "./format";
import { BackolonErrorArgs, BackolonErrorMessageKey } from "./messages";

const NO_OFFENSE: readonly never[] = freeze([]);
const NO_CHILDREN: readonly BaseBackolonError[] = freeze([]);

/** Generic base class for an error thrown by a Backolon program. */
export class BaseBackolonError<
    T extends BackolonErrorMessageKey = BackolonErrorMessageKey,
> extends Error {
    constructor(
        message?: T,
        readonly offense: BackolonErrorArgs[T] = NO_OFFENSE as any,
        public traceback: LinkedList<StackTreeNode> = null,
        readonly children: readonly BaseBackolonError[] = NO_CHILDREN,
        options: ErrorOptions = {},
    ) {
        super(message, options);
    }
    override get name(): string {
        return this.constructor.name;
    }
    toString(): string {
        return `${this.name}: ${this.message}\n${formatStackTraceCompact(
            compressStackTree(LinkedList_toArray(this.traceback)),
        )}${
            this.cause instanceof BaseBackolonError
                ? `\ncaused by: ${this.cause.toString()}`
                : ""
        }${this.children
            .map((c) =>
                c
                    .toString()
                    .split("\n")
                    .map((l) => "  " + l)
                    .join("\n"),
            )
            .join("\n\n")}`;
    }
}

/** Something very unexpected went wrong. */
export class RuntimeError extends BaseBackolonError {}
/** The user pressed the stop button. */
export class KeyboardInterrupt extends BaseBackolonError {}
/** The call stack ran out: unbounded recursion. */
export class RecursionError extends RuntimeError {}

/** Base for all normal errors. */
export class BackolonError extends BaseBackolonError {}

/** Wrong type of value (e.g. expected a number, got string). */
export class BTypeError extends BackolonError {}
/**
 * Correct type, but invalid in some other way (e.g. repeating a sequence a
 * non-integer number of times).
 */
export class ValueError extends BackolonError {}
/** Variable not found. */
export class NameError extends BackolonError {}
/**
 * Base for failed lookups of an item of a collection.
 *
 * TODO: expose this in some kind of "types" module?
 */
export class LookupError extends BackolonError {}
/** A mapping has no such key. */
export class KeyError extends LookupError {}
/** A sequence index is out of range. */
export class IndexError extends LookupError {}
/** An object has no such attribute. */
export class AttributeError extends LookupError {}
/** Input ended where more was expected. */
export class EOFError extends BackolonError {}
/** Unparseable syntax or bad usage. */
export class BSyntaxError extends BackolonError {}
/** Function is not implemented. */
export class NotImplementedError extends BackolonError {}

/** Base class for errors that occur when importing a module. */
export class ImportError extends BackolonError {}
/** The requested module doesn't exist. */
export class ModuleNotFoundError extends ImportError {}
/** The module tried to (directly or indirectly) import itself. */
export class CircularImportError extends ImportError {}

/** Error regarding mathematical operations */
export class MathError extends ValueError {}
/** Result too large to represent */
export class OverflowError extends MathError {}
/**
 * Doing something that would produce an indeterminate form, including division
 * by zero, but also including things such as trying to invert a singular
 * matrix.
 */
export class DivideByZeroError extends MathError {}

// Bun's keepNames doesn't work yet :(
for (const [name, cls] of objectEntries({
    BaseBackolonError,
    RuntimeError,
    KeyboardInterrupt,
    RecursionError,
    BackolonError,
    TypeError: BTypeError,
    ValueError,
    NameError,
    LookupError,
    KeyError,
    IndexError,
    AttributeError,
    EOFError,
    SyntaxError: BSyntaxError,
    NotImplementedError,
    ImportError,
    ModuleNotFoundError,
    CircularImportError,
    MathError,
    OverflowError,
    DivideByZeroError,
}))
    Reflect.defineProperty(cls, "name", { value: name });

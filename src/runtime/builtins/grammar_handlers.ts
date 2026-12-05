import { LinkedList } from "@r47onfire/game-math";
import { CSTNode } from "@r47onfire/nebula";
import { isArray } from "lib0/array";
import { abs } from "lib0/math";
import { BSyntaxError, BTypeError } from "../../errors/classes";
import { StackTreeNode } from "../../errors/compress";
import { Builtin, Signature } from "../../obj/builtin_function";
import {
    bool,
    IndexRef,
    NameRef,
    None,
    NoneWrapper,
    NotImplemented,
    Ref,
    RefWrapper,
    nodeToRef,
    runBinaryMethod,
} from "../../obj/protocol";
import { callValue } from "../call";
import { Env } from "../env";
import { handleError, TryCatchHandler } from "../trycatch";
import type { Task, TaskGen } from "../vm";
import { assignOrDestructure, destructure } from "./destructure";
import { BackolonGrammarHooks } from "./hooks";

function* forceToCSTNode(
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    node: any,
): TaskGen<CSTNode<any>> {
    while (!(node instanceof CSTNode)) {
        node = yield* handleError(
            task,
            env,
            traceback,
            handlers,
            new BTypeError("backolon.eval.not_a_cst_node"),
        );
    }
    return node;
}

/**
 * The signature every run handler is called with: one argument, the form being
 * evaluated, delivered unevaluated -- a run handler IS the evaluation of its
 * form, so the form cannot be evaluated first.
 */
const FORM_SIG: Signature<["node"], never, [], never> = {
    byName: { node: { kind: "normal" } },
    head: ["node"],
    tail: [],
};

/**
 * Build a run handler from its implementation. The implementation receives the
 * form as a CSTNode; the call machinery delivers arguments as unknown values,
 * so the narrowing to a node happens here, once.
 */
export const makeFormFunc = (
    impl: (
        task: Task,
        env: Env,
        traceback: LinkedList<StackTreeNode>,
        handlers: LinkedList<TryCatchHandler>,
        node: CSTNode<any>,
    ) => TaskGen<any>,
): BackolonGrammarHooks["run"] =>
    new Builtin<Signature<["node"], never, [], never>, any>(function* (
        task,
        env,
        traceback,
        handlers,
        node,
    ) {
        return yield* impl(
            task,
            env,
            traceback,
            handlers,
            yield* forceToCSTNode(task, env, traceback, handlers, node),
        );
    }, FORM_SIG);

/**
 * The text a leaf form wraps: a name's identifier, a number's digits, a string
 * part's characters -- always the leaf's one text child.
 */
export const leafText = ({ children: { 0: a } }: CSTNode<any>): string =>
    a!.text!;

const pureValueCache = new WeakMap<CSTNode<any>, any>();

/** Whether every part of `node` is marked pure in the grammar. */
export const allPartsPure = (task: Task, node: CSTNode<any>): boolean =>
    node.children!.every((part) => task.grammar[part.type]?.pure === true);

/** Demote a BigInt to a Number when it would be safe to do so. */
const collapseBigInt = (n: bigint): bigint | number => {
    const n2 = Number(n);
    return Number.isFinite(n2) && BigInt(n2) === n ? n2 : n;
};

/** The exact value of an integer literal's digits in the given base. */
export const integerValue = (digits: string, base: number): bigint | number =>
    collapseBigInt(
        [...digits].reduce(
            (acc, ch) => acc * BigInt(base) + BigInt(parseInt(ch, base)),
            0n,
        ),
    );

/**
 * The value of a decimal literal: computed exactly, like an integer, when the
 * literal's exact value is an integer in range; the nearest double otherwise.
 */
export const decimalValue = (text: string): bigint | number => {
    if (!/[.e]/i.test(text)) return integerValue(text, 10);
    const [mantissa, exp] = text.split(/e/i);
    const [int, frac = ""] = mantissa!.split(".");
    const decimalPoint = Number(exp ?? 0) - frac.length;
    const sigFigs = BigInt(int + frac);
    if (abs(decimalPoint) <= 10000) {
        if (decimalPoint >= 0)
            return collapseBigInt(sigFigs * 10n ** BigInt(decimalPoint));
        if (sigFigs % 10n ** BigInt(-decimalPoint) === 0n)
            return collapseBigInt(sigFigs / 10n ** BigInt(-decimalPoint));
    }
    return parseFloat(text);
};

/** The one-character escapes an interpolated string recognizes. */
const KNOWN_ESCAPES: Record<string, string> = {
    a: "\x07",
    b: "\b",
    e: "\x1b",
    f: "\f",
    n: "\n",
    r: "\r",
    t: "\t",
    v: "\v",
    z: "\0",
    '"': '"',
    "'": "'",
    "\\": "\\",
};

/**
 * The run implementation shared by both string forms: the parts, each evaluated
 * to the string it stands for, concatenated. The result is cached when every
 * part is pure -- a string with an interpolation in it is not, so it is
 * recomputed, and its interpolations re-evaluated, every time it is evaluated.
 */
export const stringValue = function* (
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    node: CSTNode<any>,
): TaskGen<string> {
    if (pureValueCache.has(node)) return pureValueCache.get(node);
    let out = "";
    for (const part of node.children!)
        out += yield* task.eval(part, env, traceback, handlers, []);
    if (allPartsPure(task, node)) pureValueCache.set(node, out);
    return out;
};

/**
 * The run implementation for `number`: the value of its one part, cached the
 * same way as a string's -- every number part is pure, so a number literal is a
 * constant.
 */
export const numberValue = function* (
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    node: CSTNode<any>,
): TaskGen<bigint | number> {
    if (pureValueCache.has(node)) return pureValueCache.get(node);
    const value = yield* task.eval(
        node.children![0]!,
        env,
        traceback,
        handlers,
        [],
    );
    if (allPartsPure(task, node)) pureValueCache.set(node, value);
    return value;
};

export const hexEscape = makeFormFunc(
    function* (task, env, traceback, handlers, node) {
        return String.fromCodePoint(parseInt(leafText(node), 16));
    },
);

export const knownEscape = makeFormFunc(
    function* (task, env, traceback, handlers, node) {
        const ch = leafText(node);
        const decoded = KNOWN_ESCAPES[ch];
        if (decoded === undefined) {
            return yield* handleError(
                task,
                env,
                traceback,
                handlers,
                new BSyntaxError("backolon.string.unknown_escape", [ch]),
            );
        }
        return decoded;
    },
);

type FormImpl = Parameters<typeof makeFormFunc>[0];
type DestructureImpl = (
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    node: CSTNode<any>,
    value: any,
    create: boolean,
) => TaskGen<any>;

/**
 * The signature every destructure handler is called with: the target form, the
 * value being distributed into it, and whether name leaves declare (a
 * declaration) or are written through (an assignment).
 */
const DESTRUCTURE_SIG: Signature<
    ["node", "value", "create"],
    never,
    [],
    never
> = {
    byName: {
        node: { kind: "normal" },
        value: { kind: "normal" },
        create: { kind: "normal" },
    },
    head: ["node", "value", "create"],
    tail: [],
};

/**
 * Build a destructure handler from its implementation, the way
 * {@link makeFormFunc} builds a run handler.
 */
export const makeDestructureFunc = (
    impl: DestructureImpl,
): BackolonGrammarHooks["destructure"] =>
    new Builtin<Signature<["node", "value", "create"], never, [], never>, any>(
        function* (task, env, traceback, handlers, node, value, create) {
            return yield* impl(
                task,
                env,
                traceback,
                handlers,
                yield* forceToCSTNode(task, env, traceback, handlers, node),
                value,
                create as boolean,
            );
        },
        DESTRUCTURE_SIG,
    );

/**
 * A name evaluates to a wrapper around a reference to the variable. Evaluation
 * reads the wrapper for any caller that did not whitelist wrappers, so the read
 * -- including the error for a name that does not exist -- happens in the
 * reference's `__get__`, not here.
 */
export const nameValue: FormImpl = function* (
    task,
    env,
    traceback,
    handlers,
    node,
) {
    return new RefWrapper(new NameRef(env, leafText(node)));
};

/** Destructuring into a name: declare it, or write through its reference. */
export const nameDestructure: DestructureImpl = function* (
    task,
    env,
    traceback,
    handlers,
    node,
    value,
    create,
) {
    const name = leafText(node);
    if (create) {
        yield* env.add(name, value, task, traceback, handlers);
    } else {
        yield* new NameRef(env, name).setValue(
            task,
            env,
            traceback,
            handlers,
            value,
        );
    }
};

/**
 * An indexing evaluates to a reference to the member: the base is evaluated,
 * then each (operator, member) link builds an IndexRef over the previous link's
 * value. Only the last link stays a reference; the evaluation of the whole form
 * reads it, as with a name.
 */
export const indexingValue: FormImpl = function* (
    task,
    env,
    traceback,
    handlers,
    node,
) {
    const children = node.children!;
    // If the head is a chain that already went dead (a call on a `?.` link, say),
    // the wrapper reaches this handler, which keeps the next chain (here) from exploding.
    let current = yield* task.eval(children[0]!, env, traceback, handlers, [
        NoneWrapper,
    ]);
    for (let i = 1; i + 1 < children.length; i += 2) {
        if (current instanceof NoneWrapper) return current;
        if (current instanceof None) return new NoneWrapper(current);
        const op = children[i]!;
        const member = children[i + 1]!;
        if (
            op.type === "null_dot" &&
            (current === null || current === undefined)
        )
            return new NoneWrapper(new None(current));
        const key =
            member.type === "name"
                ? leafText(member)
                : yield* task.eval(member, env, traceback, handlers, []);
        const ref = new IndexRef(current, key);
        current =
            i + 2 < children.length
                ? yield* callValue(
                      task,
                      env,
                      traceback,
                      handlers,
                      ref.__get__,
                      ref,
                      [],
                  )
                : new RefWrapper(ref);
    }
    return current;
};

/**
 * A call: evaluate the callee, then call it with the argument forms, which the
 * call machinery binds against its signature. If the callee returns a reference
 * it is returned as-is; the caller of the whole form decides whether it is read
 * (the usual case) or assigned through.
 */
export const callImpl: FormImpl = function* (
    task,
    env,
    traceback,
    handlers,
    node,
) {
    const { 0: calleeNode, 1: argsNode } = node.children!;
    // Whitelist NoneWrapper so we can chain its value calls
    const callee = yield* task.eval(calleeNode!, env, traceback, handlers, [
        NoneWrapper,
    ]);
    return yield* callValue(
        task,
        env,
        traceback,
        handlers,
        callee instanceof NoneWrapper ? callee.ref : callee,
        undefined,
        argsNode!.children!.slice(),
    );
};

/**
 * A collection literal: an object if it has keyword items, an array otherwise.
 * (A collection with keyword items is a map; positional items among them are
 * not yet meaningful and are skipped.)
 */
export const collectionValue: FormImpl = function* (
    task,
    env,
    traceback,
    handlers,
    node,
) {
    const children = node.children!;
    if (children.some((item) => item.type === "kw")) {
        const obj: Record<string, any> = {};
        for (const item of children) {
            if (item.type !== "kw") continue;
            const { 0: keyNode, 1: valueNode } = item.children!;
            obj[leafText(keyNode!)] = yield* task.eval(
                valueNode!,
                env,
                traceback,
                handlers,
                [],
            );
        }
        return obj;
    }
    const arr: any[] = [];
    for (const item of children)
        arr.push(yield* task.eval(item, env, traceback, handlers, []));
    return arr;
};

/**
 * Destructuring into a collection pattern: the value's parts go to the
 * corresponding subpatterns -- by position for a list pattern, by key for a map
 * pattern.
 */
export const collectionDestructure: DestructureImpl = function* (
    task,
    env,
    traceback,
    handlers,
    node,
    value,
    create,
) {
    const children = node.children!;
    const mismatch = () =>
        handleError(
            task,
            env,
            traceback,
            handlers,
            new BTypeError("backolon.variable.destructure_mismatch", [value]),
        );
    if (children.some((item) => item.type === "kw")) {
        if (value === null || typeof value !== "object")
            return yield* mismatch();
        for (const item of children) {
            if (item.type !== "kw") continue;
            const { 0: keyNode, 1: subpattern } = item.children!;
            yield* destructure(
                task,
                env,
                traceback,
                handlers,
                subpattern!,
                value[leafText(keyNode!)],
                create,
            );
        }
        return;
    }
    if (!isArray(value)) return yield* mismatch();
    for (let i = 0; i < children.length; i++) {
        yield* destructure(
            task,
            env,
            traceback,
            handlers,
            children[i]!,
            value[i],
            create,
        );
    }
};

/**
 * An assignment operator's implementation. `op` is "=" for a plain assignment,
 * "&&" or "||" for a short-circuiting one, or a binary operator's name ("add",
 * "mul", ...) for a compound one.
 */
const assignmentFactory = (op: string): FormImpl =>
    function* (task, env, traceback, handlers, node) {
        const { 0: targetNode, 1: valueNode } = node.children!;
        if (op === "=")
            return yield* assignOrDestructure(
                task,
                env,
                traceback,
                handlers,
                targetNode!,
                valueNode!,
            );
        // Every other assignment resolves the target once, reads it,
        // combines, and writes the result back through the same reference:
        // the target's parts are evaluated exactly once.
        const target = yield* nodeToRef(
            task,
            env,
            traceback,
            handlers,
            targetNode!,
        );
        const current = yield* callValue(
            task,
            env,
            traceback,
            handlers,
            target.__get__,
            target,
            [],
        );
        if (op === "&&" || op === "||") {
            const truthy = yield* bool(task, env, traceback, handlers, current);
            if ((op === "&&") !== truthy) return current;
            const value = yield* task.eval(
                valueNode!,
                env,
                traceback,
                handlers,
                [],
            );
            yield* target.setValue(task, env, traceback, handlers, value);
            return value;
        }
        // Try the in-place method first, only fall back to binary op if it
        // doesn't exist or defers
        let result: any = NotImplemented;
        const inPlaceMethod = current?.[`__i${op}__`];
        if (inPlaceMethod !== undefined) {
            // Call with the raw node, this allows __iop__s to be lazy
            result = yield* callValue(
                task,
                env,
                traceback,
                handlers,
                inPlaceMethod,
                current,
                [valueNode!],
            );
        }
        if (result === NotImplemented) {
            const rhs = yield* task.eval(
                valueNode!,
                env,
                traceback,
                handlers,
                [],
            );
            result = yield* runBinaryMethod(
                task,
                env,
                traceback,
                handlers,
                op,
                current,
                rhs,
            );
        }
        yield* target.setValue(task, env, traceback, handlers, result);
        return result;
    };

/** A ready run handler for an assignment operator node. */
export const makeAugmentedAssignment = (
    op: string,
): BackolonGrammarHooks["run"] => makeFormFunc(assignmentFactory(op));

/** `value -> target`: an assignment with the value on the left. */
export const assignRevImpl: FormImpl = function* (
    task,
    env,
    traceback,
    handlers,
    node,
) {
    const { 0: valueNode, 1: targetNode } = node.children!;
    return yield* assignOrDestructure(
        task,
        env,
        traceback,
        handlers,
        targetNode!,
        valueNode!,
    );
};

/**
 * A simple `let`: each binding's value is destructured into its pattern,
 * declaring the pattern's names. A bare binding initializes to `null`.
 */
export const simpleLetImpl: FormImpl = function* (
    task,
    env,
    traceback,
    handlers,
    node,
) {
    const c = node.children![0]!.children;
    for (let i = 0; i < c.length; i++) {
        const binding = c[i]!;
        if (binding.type === "name") {
            yield* env.add(leafText(binding), null, task, traceback, handlers);
        } else {
            const { 0: pattern, 1: valueNode } = binding.children!;
            const value = yield* task.eval(
                valueNode!,
                env,
                traceback,
                handlers,
                [],
            );
            yield* destructure(
                task,
                env,
                traceback,
                handlers,
                pattern!,
                value,
                true,
            );
        }
    }
    return null;
};

/**
 * `&target`: the reference the target denotes, as a plain value -- stored,
 * passed and returned like any other value, and never read implicitly.
 */
export const refImpl: FormImpl = function* (
    task,
    env,
    traceback,
    handlers,
    node,
) {
    return yield* nodeToRef(task, env, traceback, handlers, node.children![0]!);
};

/**
 * `*ref`: the location a reference value denotes, in the same wrapper a
 * location-producing form evaluates to -- so a value position reads it, and an
 * assignment target position writes through it.
 */
export const derefImpl: FormImpl = function* (
    task,
    env,
    traceback,
    handlers,
    node,
) {
    const operand = yield* task.eval(
        node.children![0]!,
        env,
        traceback,
        handlers,
        [],
    );
    if (!(operand instanceof Ref))
        return yield* handleError(
            task,
            env,
            traceback,
            handlers,
            new BTypeError("backolon.operator.unary.wrong_type", [
                "*",
                operand,
            ]),
        );
    return new RefWrapper(operand);
};

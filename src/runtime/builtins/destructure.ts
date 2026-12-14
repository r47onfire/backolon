import type { CSTNode } from "@r47onfire/nebula";
import { isArray } from "lib0/array";
import { type Context } from "..";
import { BTypeError } from "../../errors/classes";
import { directAssign, nodeToRef } from "../../obj/protocol";
import { AttrRef, Ref } from "../../obj/ref";
import { objectEntries } from "../../utils";
import { callValue } from "../call";
import { currentModule, LazyBuiltinModule } from "../modules/module";
import { handleError } from "../trycatch";
import { type TaskGen } from "../vm";

/**
 * Distribute an already-evaluated value into an assignment target.
 *
 * If the target's grammar entry has a `destructure` hook, the hook decides how
 * the value's parts correspond to the target's subpatterns (a collection
 * pattern, say), recursing into this function for each subpattern. A target
 * with no hook is a single location: it is resolved to a reference and the
 * whole value is written through it.
 *
 * @param ctx The context the assignment is occurring in; new variables are
 *   declared in its environment (if `create` is true).
 * @param assignmentTarget The CST node of the expression being assigned.
 * @param assignedValue The value to assign.
 * @param create True if this is a declaration (i.e. the `let` keyword), which
 *   declares name leaves in `env` instead of writing through them.
 */
export function* destructure(
    ctx: Context,
    assignmentTarget: CSTNode<any>,
    assignedValue: any,
    create: boolean,
): TaskGen<any> {
    const rule = currentModule(ctx)!.grammar[assignmentTarget.type];
    if (rule?.destructure !== undefined) {
        return yield* callValue(
            ctx,
            rule.destructure,
            rule,
            [assignmentTarget, assignedValue, create],
            true,
        );
    }
    yield* (yield* nodeToRef(ctx, assignmentTarget)).set(ctx, assignedValue);
}

/**
 * A resolved assignment target: a single reference, or a tree of them shaped
 * like a destructuring pattern (a list for a list pattern, an object by key for
 * a map pattern).
 */
export type CapturedTarget =
    Ref | CapturedTarget[] | { [key: string]: CapturedTarget };

/**
 * Resolve an assignment target into a {@link CapturedTarget}, evaluating the
 * target's parts exactly once: the mirror image of {@link destructure}. If the
 * target's grammar entry has a `capture` hook, the hook assembles the tree from
 * its subpatterns' captures; any other target is a single location, resolved to
 * its reference.
 */
export function* captureTarget(
    ctx: Context,
    assignmentTarget: CSTNode<any>,
): TaskGen<CapturedTarget> {
    const rule = currentModule(ctx)!.grammar[assignmentTarget.type];
    if (rule?.capture !== undefined) {
        return yield* callValue(
            ctx,
            rule.capture,
            rule,
            [assignmentTarget],
            true,
        );
    }
    return yield* nodeToRef(ctx, assignmentTarget);
}

/** Read a captured target's current value, shaped like the target. */
export function* readCaptured(
    ctx: Context,
    captured: CapturedTarget,
): TaskGen<any> {
    if (captured instanceof Ref) {
        const ref = captured as Ref;
        return yield* callValue(ctx, ref.__get__, ref, []);
    }
    if (isArray(captured)) {
        const arr: any[] = [];
        for (let i = 0; i < captured.length; i++)
            arr.push(yield* readCaptured(ctx, captured[i]!));
        return arr;
    }
    const obj: Record<string, any> = {};
    const entries = objectEntries(captured as Record<string, any>);
    for (let i = 0; i < entries.length; i++) {
        const { 0: key, 1: value } = entries[i]!;
        obj[key] = yield* readCaptured(ctx, value);
    }
    return obj;
}

/**
 * Write an already-evaluated value through a captured target, distributing it
 * over the tree the way {@link destructure} distributes over a pattern.
 */
export function* writeCaptured(
    ctx: Context,
    captured: CapturedTarget,
    value: any,
): TaskGen<void> {
    if (captured instanceof Ref) {
        yield* (captured as Ref).set(ctx, value);
        return;
    }
    const mismatch = () =>
        handleError(
            ctx,
            new BTypeError("backolon.variable.destructure_mismatch", [value]),
        );
    if (isArray(captured)) {
        if (!isArray(value)) return yield* mismatch();
        for (let i = 0; i < captured.length; i++)
            yield* writeCaptured(ctx, captured[i]!, value[i]);
        return;
    }
    if (value === null || typeof value !== "object") return yield* mismatch();
    if (value instanceof LazyBuiltinModule) yield* value.ensureLoaded(ctx);
    const entries = objectEntries(captured as Record<string, any>);
    for (let i = 0; i < entries.length; i++) {
        const { 0: key, 1: item } = entries[i]!;
        const ref = new AttrRef(value, key);
        yield* writeCaptured(
            ctx,
            item,
            yield* callValue(ctx, ref.__get__, ref, []),
        );
    }
}

/**
 * Assign a right-hand side form to a target form (a plain assignment, in either
 * direction). This is the one place the two assignment mechanisms meet: a
 * target whose grammar entry has a `destructure` hook is a composite pattern,
 * so the value is evaluated and distributed into it; any other target is a
 * single location, assigned through its reference's `__set__`, which receives
 * the value form unevaluated.
 */
export function* assignOrDestructure(
    ctx: Context,
    targetNode: CSTNode<any>,
    valueNode: CSTNode<any>,
): TaskGen<any> {
    const rule = currentModule(ctx)!.grammar[targetNode.type];
    if (rule?.destructure !== undefined) {
        const value = yield* ctx.task.eval(valueNode, ctx, []);
        yield* destructure(ctx, targetNode, value, false);
        return value;
    }
    return yield* directAssign(ctx, targetNode, valueNode);
}

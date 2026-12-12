import type { CSTNode } from "@r47onfire/nebula";
import { type Context } from "..";
import { directAssign, nodeToRef } from "../../obj/protocol";
import { callValue } from "../call";
import { currentModule } from "../modules/module";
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
 * Read the current value of an assignment target, shaped like the target: the
 * mirror image of {@link destructure}. If the target's grammar entry has a
 * `capture` hook, the hook assembles the shape from its subpatterns' captures;
 * any other target is a single location, read through its reference.
 */
export function* captureOldValue(
    ctx: Context,
    assignmentTarget: CSTNode<any>,
): TaskGen<any> {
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
    const ref = yield* nodeToRef(ctx, assignmentTarget);
    return yield* callValue(ctx, ref.__get__, ref, []);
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

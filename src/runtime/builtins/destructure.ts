import type { LinkedList } from "@r47onfire/game-math";
import type { CSTNode } from "@r47onfire/nebula";
import { Env } from "..";
import type { StackTreeNode } from "../../errors";
import { assignTarget, resolveTarget, setTargetValue } from "../../obj";
import { callValue } from "../call";
import type { TryCatchHandler } from "../trycatch";
import { type Task, type TaskGen } from "../vm";

/**
 * Distribute an already-evaluated value into an assignment target.
 *
 * If the target's grammar entry has a `destructure` hook, the hook decides how
 * the value's parts correspond to the target's subpatterns (a collection
 * pattern, say), recursing into this function for each subpattern. A target
 * with no hook is a single location: it is resolved to a reference and the
 * whole value is written through it.
 *
 * @param env The environment the assignment is occurring in, in which new
 *   variables should be declared (if `create` is true).
 * @param assignmentTarget The CST node of the expression being assigned.
 * @param assignedValue The value to assign.
 * @param create True if this is a declaration (i.e. the `let` keyword), which
 *   declares name leaves in `env` instead of writing through them.
 */
export function* destructure(
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    assignmentTarget: CSTNode<any>,
    assignedValue: any,
    create: boolean,
): TaskGen<any> {
    const rule = task.grammar[assignmentTarget.type];
    if (rule?.destructure !== undefined) {
        return yield* callValue(
            task,
            env,
            traceback,
            handlers,
            rule.destructure,
            rule,
            [assignmentTarget, assignedValue, create],
            true,
        );
    }
    yield* setTargetValue(
        task,
        env,
        traceback,
        handlers,
        yield* resolveTarget(task, env, traceback, handlers, assignmentTarget),
        assignedValue,
    );
}

/**
 * Assign a right-hand side form to a target form (a plain assignment, in either
 * direction). This is the one place the two assignment mechanisms meet: a
 * target whose grammar entry has a `destructure` hook is a composite pattern,
 * so the value is evaluated and distributed into it; any other target is a
 * single location, assigned through its reference's `__set__`, which receives
 * the value form unevaluated.
 */
export function* assignForm(
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    targetNode: CSTNode<any>,
    valueNode: CSTNode<any>,
): TaskGen<any> {
    const rule = task.grammar[targetNode.type];
    if (rule?.destructure !== undefined) {
        const value = yield* task.eval(valueNode, env, traceback, handlers, []);
        yield* destructure(
            task,
            env,
            traceback,
            handlers,
            targetNode,
            value,
            false,
        );
        return value;
    }
    return yield* assignTarget(
        task,
        env,
        traceback,
        handlers,
        targetNode,
        valueNode,
    );
}

import { LinkedList } from "@r47onfire/game-math";
import { Env } from "..";
import { StackTreeNode } from "../../errors";
import { TryCatchHandler } from "../trycatch";
import { TaskGen, type Task } from "../vm";
import { CSTNode } from "@r47onfire/nebula";

export function* destructure(
    task: Task,
    env: Env,
    traceback: LinkedList<StackTreeNode>,
    handlers: LinkedList<TryCatchHandler>,
    assignmentTarget: CSTNode<any>,
    assignedValue: any,
    create: boolean,
): TaskGen<any> {}

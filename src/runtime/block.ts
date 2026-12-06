import type { CSTNode } from "@r47onfire/nebula";
import { BTypeError } from "../errors/classes";
import { NativelyCallable, type Signature } from "../obj";
import { type Identifier, objectEntries } from "../utils";
import { Context } from "./context";
import { Env } from "./env";
import { handleError } from "./trycatch";
import type { TaskGen } from "./vm";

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
    ) {
        super(BLOCK_SIG);
    }
    *run(ctx: Context, _: any, { 0: injected = [] }: [any[]]): TaskGen<any> {
        let env = this.env;
        if (injected.length > 0) {
            const newscope = new Map<Identifier, any>();
            for (let i = 0; i < injected.length; i++) {
                let item = injected[i];
                for (;;) {
                    if (item instanceof Map) {
                        for (let { 0: key, 1: value } of item.entries())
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
        const newEnv = ctx.setEnv(env);
        for (const form of this.forms) {
            result = yield* ctx.task.eval(form, newEnv, []);
        }
        return result;
    }
}

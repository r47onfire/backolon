import {
    Builtin,
    NO_ARGS_SIG,
    SIGNATURE,
    type Signature,
} from "../obj/builtin_function";
import { Ellipsis } from "../obj/no_truth_value";
import type { Iterable, Iterator } from "../obj/protocol";
import { TailCall } from "../obj/wrapper";
import { prototypeDefaults } from "../utils";
import { callValue } from "./call";
import type { Context } from "./context";
import { Lambda } from "./lambda";
import type { TaskGen } from "./vm";

/**
 * A value a script `yield` hands to its consumer, JS-yielded up the
 * {@link TaskGen} chain.
 */
export class Yielded {
    constructor(readonly value: any) {}
}

/** A value that should be an iterable and yield every value. */
export class YieldAllFrom {
    constructor(readonly value: any) {}
}

const DONE = Symbol("done");
/**
 * A running generator. Wraps a parked {@link TaskGen} and provides the yielded
 * values.
 *
 * `__next__(send?)` steps the parked generator: a {@link Yielded} value is
 * returned to the caller and the generator stays parked; a promise is
 * re-yielded to the outer task driver to await, and its resolution is fed back
 * in -- so async inside the generator body (input(), host calls) is invisible
 * to both sides, as everywhere else. When the body finishes (or throws), the
 * generator is exhausted and every later `__next__` returns Ellipsis. The
 * body's return value is discarded: Ellipsis is the only exhaustion signal, so
 * a return value would have nowhere to go.
 */
export class BackolonGenerator implements Iterable, Iterator {
    declare [DONE]: boolean;
    constructor(private readonly gen: TaskGen<any>) {}

    declare __iter__: Builtin<typeof NO_ARGS_SIG, BackolonGenerator>;
    declare __next__: Builtin<any, any>;
    static {
        prototypeDefaults(this, {
            [DONE]: false,
            __iter__: new Builtin(function* (this: BackolonGenerator) {
                return this;
            }, NO_ARGS_SIG),
            __next__: new Builtin(
                function* (this: BackolonGenerator, _ctx, send): TaskGen<any> {
                    if (this[DONE]) return Ellipsis;
                    let resume: any = send;
                    let throwIn: { error: unknown } | undefined;
                    for (;;) {
                        let step: IteratorResult<any, any>;
                        try {
                            step = throwIn
                                ? this.gen.throw(throwIn.error)
                                : this.gen.next(resume);
                        } catch (e) {
                            this[DONE] = true;
                            throw e;
                        }
                        if (step.done) {
                            this[DONE] = true;
                            return Ellipsis;
                        }
                        if (step.value instanceof Yielded)
                            return step.value.value;
                        // sort of have to duplicate the promise park code from Task here :(
                        try {
                            resume = yield step.value;
                            throwIn = undefined;
                        } catch (e) {
                            throwIn = { error: e };
                        }
                    }
                },
                {
                    head: ["send"],
                    tail: [],
                    byName: { send: { kind: "normal", opt: true } },
                } satisfies Signature<["send"], never, [], never>,
            ),
        });
    }
}

/**
 * A generator function: a {@link Lambda} whose call does not run the body, but
 * captures the would-be invocation as a parked generator and returns it as a
 * {@link BackolonGenerator}. Made by the `gen` builtin from an ordinary fn,
 * keeping its body, closure, signature, and docstring.
 *
 * `__iter__` calls it with no arguments, so `for x = genFn do ... end` works
 * when the generator takes no parameters.
 */
export class GeneratorLambda extends Lambda {
    static fromLambda(lambda: Lambda): GeneratorLambda {
        const gen = new GeneratorLambda(
            lambda.body,
            lambda.closureEnv,
            lambda.vm,
            lambda[SIGNATURE],
            lambda.__doc__,
            lambda.destructurePattern,
        );
        gen.__name__ = lambda.__name__;
        if (lambda.name !== undefined) gen.name = lambda.name;
        return gen;
    }

    override *run(
        ctx: Context,
        thisArg: any,
        realArgs: any[],
    ): TaskGen<BackolonGenerator> {
        // super.run is a generator function: calling it only captures the
        // invocation, the body does not run until the first __next__. A
        // lambda invocation is a TailCall for its body, but we actually
        // need the value here
        const invocation = super.run(ctx, thisArg, realArgs);
        return new BackolonGenerator(
            (function* (): TaskGen<any> {
                const result = yield* invocation;
                if (result instanceof TailCall)
                    return yield* callValue(
                        ctx,
                        result.__unwrap__,
                        result,
                        [],
                        true,
                    );
                return result;
            })(),
        );
    }

    static {
        prototypeDefaults(this, {
            __iter__: new Builtin(function* (this: GeneratorLambda, ctx) {
                return yield* callValue(ctx, this, undefined, [], true);
            }, NO_ARGS_SIG),
        });
    }
}

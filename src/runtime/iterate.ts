import { BTypeError } from "../errors/classes";
import { Ellipsis, NotImplemented } from "../obj/no_truth_value";
import { chargeAllocation } from "./audit";
import { callValue } from "./call";
import type { Context } from "./context";
import { BackolonGenerator, Yielded } from "./generator";
import { handleError } from "./trycatch";
import type { TaskGen } from "./vm";

/** Get an iterator for a value, or raise the not-iterable error. */
export function* getIterator(ctx: Context, value: any): TaskGen<any> {
    for (;;) {
        if (
            value !== null &&
            value !== undefined &&
            typeof value.__iter__ === "function"
        ) {
            const iterator = yield* callValue(
                ctx,
                value.__iter__,
                value,
                [],
                true,
            );
            if (iterator !== NotImplemented && iterator !== undefined)
                return iterator;
        }
        value = yield* handleError(
            ctx,
            new BTypeError("backolon.eval.not_iterable", [value]),
        );
    }
}

/** The next item from an iterator, or Ellipsis when exhausted. */
export function* nextItem(
    ctx: Context,
    iterator: any,
    send?: any,
): TaskGen<any> {
    return yield* callValue(
        ctx,
        iterator.__next__,
        iterator,
        send === undefined ? [] : [send],
        true,
    );
}

/** Exhaust the Backolon-style iterator, and return all the items in a list. */
export function* iterateAll(
    ctx: Context,
    value: any,
    allowString = true,
): TaskGen<any[]> {
    if (!allowString && typeof value === "string")
        return yield* handleError(
            ctx,
            new BTypeError("backolon.eval.not_iterable", [value]),
        );
    const iterator = yield* getIterator(ctx, value);
    const out: any[] = [];
    for (;;) {
        const item = yield* nextItem(ctx, iterator);
        if (item === Ellipsis) return out;
        out.push(item);
        // materializing a huge iterable allocates between loop_checks;
        // report it in chunks so an allocation budget can stop it
        if (out.length % 65536 === 0) chargeAllocation(ctx, 65536 * 32);
    }
}

/**
 * Backolon-iterator map and filter core (step function can return
 * {@link Ellipsis} to remove the item)
 */
export function* lazyIterate(
    ctx: Context,
    value: any,
    step: (item: any) => TaskGen<any>,
): TaskGen<BackolonGenerator> {
    // resolve the iterator now, so a non-iterable errors at the pipe,
    // not whenever the result happens to be consumed
    const iterator = yield* getIterator(ctx, value);
    return new BackolonGenerator(
        (function* (): TaskGen<any> {
            for (;;) {
                const item = yield* nextItem(ctx, iterator);
                if (item === Ellipsis) return;
                const out = yield* step(item);
                if (out !== Ellipsis) yield new Yielded(out);
            }
        })(),
    );
}

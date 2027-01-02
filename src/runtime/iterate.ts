import { BTypeError } from "../errors/classes";
import { Ellipsis, NotImplemented } from "../obj/no_truth_value";
import { chargeAllocation } from "./audit";
import { callValue } from "./call";
import type { Context } from "./context";
import { BackolonGenerator, Yielded } from "./generator";
import { handleError } from "./trycatch";
import { unboundMethod } from "../utils";
import type { TaskGen } from "./vm";

/**
 * Whether a value can be iterated: a host iterable, or an `__iter__` of its
 * own. Every value inherits Object.prototype's default `__iter__`, which only
 * adapts host iterables and raises not-iterable for the rest, so the default
 * does not count -- and instance access binds it, so the identity check unwraps
 * the bound wrapper first.
 */
export const isIterableValue = (value: any): boolean => {
    if (value === null || value === undefined) return false;
    const boxed = Object(value);
    return (
        typeof boxed[Symbol.iterator] === "function" ||
        (typeof boxed.__iter__ === "function" &&
            unboundMethod(boxed.__iter__) !==
                (Object.prototype as any).__iter__)
    );
};

/** Whether a value can serve as an iterator: it has a callable `__next__`. */
const hasNext = (value: any): boolean =>
    value !== null &&
    value !== undefined &&
    (typeof value.__next__ === "function" ||
        (value.__next__ !== null &&
            typeof value.__next__ === "object" &&
            "__call__" in value.__next__));

/**
 * Get an iterator for a value, or raise the not-iterable error. Resuming that
 * error supplies a replacement: an iterator, or any iterable, which is then
 * iterated in the original's place -- so resuming a failed `to_list(0)` with
 * `[1, 2]` gives `[1, 2]`. An `__iter__` that returns an iterable instead of an
 * iterator is treated the same way, rather than handing the caller a value with
 * no `__next__` to call.
 */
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
            if (iterator !== NotImplemented && iterator !== undefined) {
                if (hasNext(iterator)) return iterator;
                if (iterator !== value && isIterableValue(iterator)) {
                    value = iterator;
                    continue;
                }
            }
        }
        value = yield* handleError(
            ctx,
            new BTypeError("backolon.eval.not_iterable", [value]),
        );
        if (hasNext(value)) return value;
    }
}

/** The next item from an iterator, or Ellipsis when exhausted. */
export function* nextItem(
    ctx: Context,
    iterator: any,
    send?: any,
): TaskGen<any> {
    if (!hasNext(iterator))
        return yield* handleError(
            ctx,
            new BTypeError("backolon.eval.not_iterable", [iterator]),
        );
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

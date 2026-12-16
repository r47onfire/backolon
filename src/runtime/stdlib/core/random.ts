import {
    alea,
    LCG,
    Random_chance,
    Random_choice,
    Random_floatBetween,
    Random_indexWeighted,
    Random_intBelow,
    Random_intBetween,
    Random_sample,
    Random_shuffle_inPlace,
    xorshift32,
    type RandomSource,
} from "@r47onfire/game-math";
import { isArray } from "lib0/array";
import { min } from "lib0/math";
import { BTypeError, IndexError } from "../../../errors/classes";
import {
    Builtin,
    NO_ARGS_SIG,
    oneArg,
    oneOptArg,
    twoArgs,
    type Signature,
} from "../../../obj/builtin_function";
import { objectEntries } from "../../../utils";
import type { Context } from "../../context";
import { handleError } from "../../trycatch";
import type { BackolonVM } from "../../vm";
import { moduleHelper } from "../moduleHelper";
import { forceToNumber } from "./math";

/**
 * The `core:random` module: a seedable module-level random source and the usual
 * operations on it, built on game-math's sources (`alea`, `LCG`, `xorshift32`)
 * and `Random_*` operations.
 *
 * A source is a plain function returning a number in [0, 1). The sources made
 * here wrap game-math's, whose raw output is not always in that range:
 * `xorshift32` divides a signed 32-bit state, so half its values are negative,
 * and `LCG` goes negative for a negative seed. Wrapping takes the fractional
 * part, which maps those into [0, 1) without disturbing the distribution.
 *
 * The module-level source starts as an unseeded `alea`. [[seed]] replaces it
 * with a seeded `alea`; [[set_source]] installs a source made by [[alea]],
 * [[lcg]], or [[xorshift32]] (or any host function returning [0, 1)).
 */

/** Marks a function as a source made here, already wrapped into [0, 1). */
const SOURCE = Symbol("core:random source");

type Source = RandomSource & { [SOURCE]?: true };

/** Wrap a raw game-math source so it always returns a number in [0, 1). */
const wrapSource = (raw: RandomSource): Source => {
    const source: Source = () => {
        const value = raw();
        return value - Math.floor(value);
    };
    source[SOURCE] = true;
    return source;
};

/**
 * Raise the TypeError for an argument `name` cannot use. Resuming the error
 * supplies the call's result, as with the other builtins.
 */
const wrongType = (ctx: Context, name: string, value: unknown) =>
    handleError(
        ctx,
        new BTypeError("backolon.operator.unary.wrong_type", [name, value]),
    );

/**
 * Raise the IndexError for a draw from an empty range or sequence. There is no
 * generic value-error message key yet, so this reuses the index one.
 */
const emptyRange = (ctx: Context, obj: unknown, index: unknown) =>
    handleError(
        ctx,
        new IndexError("backolon.eval.index_out_of_range", [obj, index]),
    );

/** `value` as an integer, or undefined if it is not one. */
const asInteger = (value: unknown): number | undefined => {
    const n = forceToNumber(value);
    return n !== undefined && Number.isInteger(n) ? n : undefined;
};

/**
 * `value` as a list to draw from: a list as-is, a string as its characters (by
 * code point), anything else undefined.
 */
const asSequence = (value: unknown): unknown[] | undefined =>
    isArray(value)
        ? value
        : typeof value === "string"
          ? Array.from(value)
          : undefined;

export const createRandomModule = (vm: BackolonVM) => {
    let source: Source = wrapSource(alea());

    const seed = new Builtin(
        function* (ctx: Context, value: unknown) {
            if (value === undefined || value === null)
                source = wrapSource(alea());
            else if (typeof value === "string")
                source = wrapSource(alea(value));
            else if (forceToNumber(value) !== undefined)
                source = wrapSource(alea(String(value)));
            else return yield* wrongType(ctx, "seed", value);
            return undefined;
        },
        oneOptArg("value"),
        `Reseed the module-level source, replacing it with a fresh [[alea]] source.
The same seed always gives the same sequence. With no value (or null), the new source is seeded from the host's randomness, so the sequence is not reproducible.
This discards any source installed with [[set_source]].
.func seed(value)
..param {number | string} [value] - the seed; a number is used as its decimal string
..returns {undefined}
..throws [[TypeError]] - value is neither a number, a string, nor absent`,
    );

    const setSource = new Builtin(
        function* (ctx: Context, value: unknown) {
            if (typeof value !== "function")
                return yield* wrongType(ctx, "set_source", value);
            source =
                (value as Source)[SOURCE] === true
                    ? (value as Source)
                    : wrapSource(value as RandomSource);
            return undefined;
        },
        oneArg("source"),
        `Install source as the module-level source every operation draws from.
The source is a function returning a number in [0, 1), as made by [[alea]], [[lcg]], and [[xorshift32]]; those are already wrapped into range. Any other host function is wrapped the same way, by taking the fractional part of what it returns.
.func set_source(source)
..param {function} source - the new source
..returns {undefined}
..throws [[TypeError]] - source is not a function`,
    );

    const getSource = new Builtin(
        () => source,
        NO_ARGS_SIG,
        `The module-level source currently in use, as a function returning a number in [0, 1).
.func get_source()
..returns {function} the current source`,
    );

    const aleaBuiltin = new Builtin(
        function* (ctx: Context, seeds: unknown[]) {
            const strings: string[] = [];
            for (const seedValue of seeds) {
                if (typeof seedValue === "string") strings.push(seedValue);
                else if (forceToNumber(seedValue) !== undefined)
                    strings.push(String(seedValue));
                else return yield* wrongType(ctx, "alea", seedValue);
            }
            return wrapSource(alea(...strings));
        },
        {
            head: [],
            tail: [],
            posRest: "seeds",
            byName: { seeds: { kind: "normal" } },
        } satisfies Signature<[], "seeds", [], never>,
        `Make an Alea random number generator (Johannes Baagoe's algorithm)
Fast, with a long period and good distribution, and the source [[seed]] uses.
With no seeds it is seeded from the host's randomness.
The returned source is not installed; pass it to [[set_source]], or call it directly.
.func alea(...seeds)
..param ...seeds - seed strings (numbers are used as their decimal strings); the same seeds always give the same sequence
..returns {function} a source returning numbers in [0, 1)
..throws [[TypeError]] - a seed is neither a string nor a number`,
    );

    const lcgBuiltin = new Builtin(
        function* (ctx: Context, seedValue: unknown) {
            const n = asInteger(seedValue);
            if (n === undefined) return yield* wrongType(ctx, "lcg", seedValue);
            return wrapSource(LCG(n));
        },
        oneArg("seed"),
        `Make a linear congruential source (the ANSI C constants), seeded with seed.
Simple and fast, but the low bits are weak and nearby seeds give correlated sequences; prefer [[alea]] unless the sequence itself matters.
The returned source is not installed; pass it to [[set_source]], or call it directly.
.func lcg(seed)
..param {number} seed - the integer seed
..returns {function} a source returning numbers in [0, 1)
..throws [[TypeError]] - seed is not an integer`,
    );

    const xorshift32Builtin = new Builtin(
        function* (ctx: Context, seedValue: unknown) {
            const n = asInteger(seedValue);
            if (n === undefined)
                return yield* wrongType(ctx, "xorshift32", seedValue);
            return wrapSource(xorshift32(n));
        },
        oneArg("seed"),
        `Make a xorshift32 source, seeded with seed.
Very fast, with a period of 2**32 - 1.
A seed of 0 is treated as 1, since otherwise the generator would yield 0 constantly.
The returned source is not installed; pass it to [[set_source]], or call it directly.
.func xorshift32(seed)
..param {number} seed - the integer seed
..returns {function} a source returning numbers in [0, 1)
..throws [[TypeError]] - seed is not an integer`,
    );

    const random = new Builtin(
        () => source(),
        NO_ARGS_SIG,
        `The next number from the module-level source.
.func random()
..returns {number} a number in [0, 1)`,
    );

    const uniform = new Builtin(
        function* (ctx: Context, a: unknown, b: unknown) {
            const na = forceToNumber(a);
            if (na === undefined) return yield* wrongType(ctx, "uniform", a);
            const nb = forceToNumber(b);
            if (nb === undefined) return yield* wrongType(ctx, "uniform", b);
            return Random_floatBetween(source, na, nb);
        },
        twoArgs("a", "b"),
        `A random number between a and b: a + (b - a) * [[random]]().
The interval is half-open towards b, so with a below b the result is in [a, b); a above b works too, giving (b, a].
.func uniform(a, b)
..param {number} a - one end of the interval
..param {number} b - the other end
..returns {number} a number between a and b
..throws [[TypeError]] - an argument is not a number`,
    );

    const randint = new Builtin(
        function* (ctx: Context, a: unknown, b: unknown) {
            const na = asInteger(a);
            if (na === undefined) return yield* wrongType(ctx, "randint", a);
            const nb = asInteger(b);
            if (nb === undefined) return yield* wrongType(ctx, "randint", b);
            if (na > nb) return yield* emptyRange(ctx, a, b);
            return Random_intBetween(source, na, nb + 1);
        },
        twoArgs("a", "b"),
        `A random integer from a to b, including both ends.
.func randint(a, b)
..param {number} a - the smallest value that can come up
..param {number} b - the largest value that can come up
..returns {number} an integer in [a, b]
..throws [[TypeError]] - an argument is not an integer
..throws [[IndexError]] - a is above b, so the range is empty`,
    );

    const randrange = new Builtin(
        function* (ctx: Context, start: unknown, stop: unknown, step: unknown) {
            // randrange(stop) is randrange(0, stop); the step defaults to 1.
            // An omitted optional parameter binds null.
            if (stop == null) {
                stop = start;
                start = 0;
            } else if (start == null) start = 0;
            if (step == null) step = 1;
            const nStart = asInteger(start);
            if (nStart === undefined)
                return yield* wrongType(ctx, "randrange", start);
            const nStop = asInteger(stop);
            if (nStop === undefined)
                return yield* wrongType(ctx, "randrange", stop);
            const nStep = asInteger(step);
            if (nStep === undefined || nStep === 0)
                return yield* wrongType(ctx, "randrange", step);
            if (
                (nStep > 0 && nStart >= nStop) ||
                (nStep < 0 && nStart <= nStop)
            )
                return yield* emptyRange(ctx, start, stop);
            const count = Math.ceil((nStop - nStart) / nStep);
            return nStart + nStep * Random_intBelow(source, count);
        },
        {
            head: ["start", "stop", "step"],
            tail: [],
            byName: {
                start: { kind: "normal", opt: true },
                stop: { kind: "normal", opt: true },
                step: { kind: "normal", opt: true },
            },
        } satisfies Signature<["start", "stop", "step"], never, [], never>,
        `A random integer from the arithmetic progression start, start + step, ... stopping before stop, as with the [[range]] it names.
With one argument it is that argument as stop, starting from 0; the step defaults to 1 and may be negative, counting down towards stop.
.func randrange(start, stop, step)
..param {number} [start=0] - the first value that can come up; with no stop, this is the stop instead
..param {number} [stop] - the bound the progression stops before
..param {number} [step=1] - the difference between successive values, never 0
..returns {number} one value of the progression
..throws [[TypeError]] - an argument is not an integer, or the step is 0
..throws [[IndexError]] - there is no possible return value that satisfies the given start, stop, and step`,
    );

    const choice = new Builtin(
        function* (ctx: Context, seq: unknown) {
            const list = asSequence(seq);
            if (list === undefined) return yield* wrongType(ctx, "choice", seq);
            if (list.length === 0) return yield* emptyRange(ctx, seq, 0);
            return Random_choice(source, list);
        },
        oneArg("seq"),
        `A random item of seq. A string's items are its characters.
.func choice(seq)
..param {list | string} seq - the items to choose from
..returns {any} one item of seq
..throws [[TypeError]] - seq is neither a list nor a string
..throws [[IndexError]] - seq is empty`,
    );

    const shuffle = new Builtin(
        function* (ctx: Context, list: unknown) {
            if (!isArray(list)) return yield* wrongType(ctx, "shuffle", list);
            return Random_shuffle_inPlace(source, list);
        },
        oneArg("list"),
        `Shuffle list in place (Fisher-Yates) and return it, so the call can be used as an expression.
The list itself is mutated; slice the list for a shuffled copy.
.func shuffle(list)
..param {list} list - the list to rearrange
..returns {list} the same list, shuffled
..throws [[TypeError]] - list is not a list`,
    );

    const sample = new Builtin(
        function* (ctx: Context, population: unknown, k: unknown) {
            const list = asSequence(population);
            if (list === undefined)
                return yield* wrongType(ctx, "sample", population);
            const n = asInteger(k);
            if (n === undefined || n < 0)
                return yield* wrongType(ctx, "sample", k);
            if (n > list.length) return yield* emptyRange(ctx, population, k);
            if (n === 0) return [];
            // Random_sample returns an unshuffled copy when k reaches the
            // population size; a full sample should still be shuffled.
            return n === list.length
                ? Random_shuffle_inPlace(source, list.slice())
                : Random_sample(source, list, n);
        },
        twoArgs("population", "k"),
        `k distinct items of population, chosen without replacement, as a new list in random order.
The population is not changed.
A string's items are its characters, and the result is still a list of them.
.func sample(population, k)
..param {list | string} population - the items to choose from
..param {number} k - how many items to choose
..returns {list} k items of population, each at most once
..throws [[TypeError]] - population is neither a list nor a string, or k is not a non-negative integer
..throws [[IndexError]] - k is larger than the population`,
    );

    const chance = new Builtin(
        function* (ctx: Context, p: unknown) {
            const n = forceToNumber(p);
            if (n === undefined) return yield* wrongType(ctx, "chance", p);
            return Random_chance(source, n);
        },
        oneArg("p"),
        `True with probability p: whether [[random]]() comes up at or below p.
p at or above 1 is always true and p below 0 always false; p = 0 is true only if the source returns exactly 0.
.func chance(p)
..param {number} p - the probability of true
..returns {boolean} whether the draw came up
..throws [[TypeError]] - p is not a number`,
    );

    const weightedChoice = new Builtin(
        function* (ctx: Context, items: unknown) {
            let entries: [unknown, unknown][];
            if (items instanceof Map) entries = [...items.entries()];
            else if (isArray(items)) {
                entries = [];
                for (const item of items) {
                    if (!isArray(item) || item.length !== 2)
                        return yield* wrongType(ctx, "weighted_choice", item);
                    entries.push([item[0], item[1]]);
                }
            } else if (
                typeof items === "object" &&
                items !== null &&
                Reflect.getPrototypeOf(items) === Object.prototype
            )
                entries = objectEntries(items);
            else return yield* wrongType(ctx, "weighted_choice", items);
            if (entries.length === 0) return yield* emptyRange(ctx, items, 0);
            const weights: number[] = [];
            let total = 0;
            for (const { 1: weight } of entries) {
                const n = forceToNumber(weight);
                if (n === undefined || !Number.isFinite(n) || n < 0)
                    return yield* wrongType(ctx, "weighted_choice", weight);
                weights.push(n);
                total += n;
            }
            if (total <= 0) return yield* emptyRange(ctx, items, 0);
            // Random_indexWeighted can walk off the end if the draw rounds
            // up to the total weight; clamp to the last positive weight.
            const index = min(
                Random_indexWeighted(source, weights),
                weights.findLastIndex((weight) => weight > 0),
            );
            return entries[index]![0];
        },
        oneArg("items"),
        `A random item of items, weighted: each item comes up with probability proportional to its weight.
An item with weight 0 is never chosen.
items is a list of [item, weight] pairs, a map from item to weight, or a record of weights by name (whose items are the names).
.func weighted_choice(items)
..param {list | Map | object} items - the items and their weights
..returns {any} one item of items
..throws [[TypeError]] - items is not a list of pairs, a map, or a record, or a weight is not a finite non-negative number
..throws [[IndexError]] - items is empty, or every weight is 0`,
    );

    return moduleHelper(vm, "core:random", {
        seed,
        set_source: setSource,
        get_source: getSource,
        alea: aleaBuiltin,
        lcg: lcgBuiltin,
        xorshift32: xorshift32Builtin,
        random,
        uniform,
        randint,
        randrange,
        choice,
        shuffle,
        sample,
        chance,
        weighted_choice: weightedChoice,
    });
};

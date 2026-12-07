import type { CSTNode } from "@r47onfire/nebula";
import { BNameError, BTypeError } from "../errors";
import { callValue } from "../runtime/call";
import type { Context } from "../runtime/context";
import type { Env } from "../runtime/env";
import { handleError } from "../runtime/trycatch";
import type { TaskGen } from "../runtime/vm";
import {
    Builtin,
    NativelyCallable,
    NO_ARGS_SIG,
    Signature,
} from "./builtin_function";
import { NotImplemented } from "./not_implemented";

/**
 * The signature of a reference's `__set__` (one lazy parameter which gets the
 * right-hand side {@link CSTNode})
 */

export const SET_SIG: Signature<["value"], never, [], never> = {
    byName: { value: { kind: "macro" } },
    head: ["value"],
    tail: [],
};
/**
 * A reference to an assignable slot, with a `__get__` and a `__set__` to read
 * and write it.
 *
 * Per-location semantics live in subclasses. `__get__` and `__set__` are
 * {@link Callable}s over {@link getValue} and {@link assign}; a subclass that
 * only stores values overrides {@link getValue} and {@link setValue}; a
 * subclass that wants control over the right-hand side's evaluation overrides
 * {@link assign} instead.
 */

export abstract class Ref {
    /** Default: dispatch directly to {@link getValue}. */
    readonly __get__ = new Builtin(
        (ctx: Context) => this.getValue(ctx),
        NO_ARGS_SIG,
    );
    /** Default: dispatch directly to {@link assign}. */
    readonly __set__ = new Builtin(
        (ctx: Context, form: unknown) => this.assign(ctx, form as CSTNode<any>),
        SET_SIG,
    );
    /**
     * Default: evaluate the form, store the value, and return it (assignment is
     * an expression). Override this in subclasses that need to skip evaluation
     * of values.
     */
    *assign(ctx: Context, form: CSTNode<any>): TaskGen<any> {
        const value = yield* ctx.task.eval(form, ctx, []);
        yield* this.setValue(ctx, value);
        return value;
    }
    /** Read this location's current value. */
    abstract getValue(ctx: Context): TaskGen<any>;
    /** Store an already-computed value in this location. */
    abstract setValue(ctx: Context, value: any): TaskGen<void>;

    /** True if this reference can supply a "this" context. */
    abstract readonly hasThis: boolean;
    /** The value of the reference's "this" context, if {@link hasThis} is true. */
    abstract readonly this_: unknown;

    /**
     * Ref is duck typed - anything with a `__get__` and `__set__` is considered
     * a Ref.
     */
    static [Symbol.hasInstance](
        x: unknown,
    ): x is { __get__: unknown; __set__: unknown } {
        return (
            typeof x === "object" &&
            x !== null &&
            Reflect.has(x, "__get__") &&
            Reflect.has(x, "__set__")
        );
    }
}

/** A reference to a variable: reads and writes go through the Env. */

export class NameRef extends Ref {
    hasThis = false;
    this_ = undefined;
    constructor(
        /**
         * The environment the name was looked up in (Env finds the scope that
         * defines it).
         */
        readonly env: Env,
        readonly name: string,
    ) {
        super();
    }
    *getValue(ctx: Context): TaskGen<any> {
        const { 0: value, 1: exists } = this.env.get(this.name);
        if (!exists) {
            return yield* handleError(
                ctx,
                new BNameError("backolon.variable.nonexistent", [this.name]),
            );
        }
        return value;
    }
    *setValue(ctx: Context, value: any): TaskGen<void> {
        yield* this.env.set(this.name, value, ctx);
        if (value?.__set_name__) {
            yield* callValue(ctx, value.__set_name__, value, [this.name], true);
        }
        if (value instanceof NativelyCallable) {
            value.name ??= this.name;
        }
    }
}
/**
 * A reference to a member of a container. Reads and writes dispatch through the
 * container's member-access dunders -- which ones depends on how the member
 * was addressed (see {@link AttrRef} and {@link ItemRef}).
 */
export abstract class MemberRef extends Ref {
    constructor(
        readonly container: any,
        readonly key: any,
    ) {
        super();
    }
    /** The dunder a read of this reference dispatches through. */
    abstract readonly getDunder: string;
    /** The dunder a write of this reference dispatches through. */
    abstract readonly setDunder: string;
    *getValue(ctx: Context): TaskGen<any> {
        return yield* callValue(
            ctx,
            this.container[this.getDunder],
            this.container,
            [this.key],
            true,
        );
    }
    *setValue(ctx: Context, value: any): TaskGen<void> {
        return yield* callValue(
            ctx,
            this.container[this.setDunder],
            this.container,
            [this.key, value],
            true,
        );
    }
}

/**
 * A reference to `container.name`. Binds `this` as well.
 */
export class AttrRef extends MemberRef {
    hasThis = true;
    getDunder = "__getattribute__";
    setDunder = "__setattr__";
    get this_() {
        return this.container;
    }
}

/**
 * A reference to `container.(key)`. Does not bind `this`.
 */
export class ItemRef extends MemberRef {
    hasThis = false;
    this_ = undefined;
    getDunder = "__getitem__";
    setDunder = "__setitem__";
}

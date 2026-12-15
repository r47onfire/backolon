import type { CSTNode } from "@r47onfire/nebula";
import { AttributeError, NameError, BTypeError } from "../errors";
import { callValue } from "../runtime/call";
import type { Context } from "../runtime/context";
import type { Env } from "../runtime/env";
import { handleError } from "../runtime/trycatch";
import type { TaskGen } from "../runtime/vm";
import { prototypeDefaults } from "../utils";
import {
    Builtin,
    NativelyCallable,
    NO_ARGS_SIG,
    Signature,
} from "./builtin_function";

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
 * and write it, and a `__del__` to delete it.
 *
 * Per-location semantics live in subclasses. `__get__` and `__set__` are
 * {@link Callable}s over {@link get} and {@link assign}; a subclass that only
 * stores values overrides {@link get} and {@link set}; a subclass that wants
 * control over the right-hand side's evaluation overrides {@link assign}
 * instead.
 */
export abstract class Ref {
    /** Default: dispatch directly to {@link get}. */
    declare __get__: Builtin<typeof NO_ARGS_SIG, any>;
    /**
     * Default: dispatch directly to {@link assign}. (Does not dispatch to
     * {@link set} since that expects the value to be evaluated first; the
     * default {@link assign} does that and then passes it to {@link set}.)
     */
    declare __set__: Builtin<typeof SET_SIG, any>;
    /** Default: dispatch directly to {@link del}. */
    declare __del__: Builtin<typeof NO_ARGS_SIG, any>;
    static {
        prototypeDefaults(this, {
            __get__: new Builtin(function (this: Ref, ctx) {
                return this.get(ctx);
            }, NO_ARGS_SIG),
            __set__: new Builtin(function (this: Ref, ctx, form: unknown) {
                return this.assign(ctx, form as CSTNode<any>);
            }, SET_SIG),
            __del__: new Builtin(function (this: Ref, ctx) {
                return this.del(ctx);
            }, NO_ARGS_SIG),
        });
    }
    /**
     * Default: evaluate the form, store the value, and return it (assignment is
     * an expression). Override this in subclasses that need to skip evaluation
     * of values.
     */
    *assign(ctx: Context, form: CSTNode<any>): TaskGen<any> {
        const value = yield* ctx.task.eval(form, ctx, []);
        yield* this.set(ctx, value);
        return value;
    }
    /** Read this location's current value. */
    abstract get(ctx: Context): TaskGen<any>;
    /** Store an already-computed value in this location. */
    abstract set(ctx: Context, value: any): TaskGen<void>;
    /**
     * Delete the location this reference denotes. The default fails
     * unconditionally (a subclass whose locations can be deleted overrides
     * this).
     */
    *del(ctx: Context): TaskGen<void> {
        return yield* handleError(
            ctx,
            new BTypeError("backolon.eval.not_deletable", [this]),
        );
    }

    /** True if this reference can supply a "this" context. */
    abstract readonly hasThis: boolean;
    /** The value of the reference's "this" context, if {@link hasThis} is true. */
    abstract readonly this_: unknown;

    /**
     * Ref is normally duck typed - anything with a `__get__` and `__set__` is
     * considered a Ref.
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

    static isRealRef<T extends Ref = Ref>(
        obj: unknown,
        class_: abstract new (...args: any[]) => T = Ref as any,
    ): obj is T {
        return Function.prototype[Symbol.hasInstance].call(class_, obj);
    }
}

/** A reference to a variable: reads and writes go through the Env. */

export class NameRef extends Ref {
    declare hasThis: false;
    declare this_: undefined;
    static {
        prototypeDefaults(this, {
            hasThis: false,
            this_: undefined,
        });
    }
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
    override *get(ctx: Context): TaskGen<any> {
        const { 0: value, 1: exists } = this.env.getC(this.name);
        if (!exists) {
            return yield* handleError(
                ctx,
                new NameError("backolon.variable.nonexistent", [this.name]),
            );
        }
        return value;
    }
    override *del(ctx: Context): TaskGen<void> {
        yield* this.env.delete(this.name, ctx);
    }
    override *set(ctx: Context, value: any): TaskGen<void> {
        yield* this.env.set(this.name, value, ctx);
        if (value?.__set_name__) {
            yield* callValue(ctx, value.__set_name__, value, [this.name], true);
        }
        // Can't have NativelyCallable have a __set_name__, since it would itself be a
        // NativelyCallable and cause infinite constructor recursion upon constructing
        // a NativelyCallable
        if (value instanceof NativelyCallable) {
            value.name ??= this.name;
        }
    }
}
/**
 * A reference to a member of a container. Reads and writes dispatch through the
 * container's member-access dunders -- which ones depends on how the member was
 * addressed (see {@link AttrRef} and {@link ItemRef}).
 */
export abstract class MemberRef extends Ref {
    constructor(
        readonly container: any,
        readonly key: any,
    ) {
        super();
    }
    /** The dunder a read of this reference dispatches through. */
    protected abstract readonly getDunder: string;
    /** The dunder a write of this reference dispatches through. */
    protected abstract readonly setDunder: string;
    /** The dunder a deletion of this reference dispatches through. */
    protected abstract readonly delDunder: string;
    override *get(ctx: Context): TaskGen<any> {
        if (this.container === null || this.container === undefined)
            return yield* handleError(
                ctx,
                new AttributeError("backolon.eval.no_attribute", [
                    this.container,
                    this.key,
                ]),
            );
        return yield* callValue(
            ctx,
            this.container[this.getDunder],
            this.container,
            [this.key],
            true,
        );
    }
    override *set(ctx: Context, value: any): TaskGen<void> {
        if (this.container === null || this.container === undefined)
            return yield* handleError(
                ctx,
                new AttributeError("backolon.eval.no_attribute", [
                    this.container,
                    this.key,
                ]),
            );
        return yield* callValue(
            ctx,
            this.container[this.setDunder],
            this.container,
            [this.key, value],
            true,
        );
    }
    override *del(ctx: Context): TaskGen<void> {
        if (this.container === null || this.container === undefined)
            return yield* handleError(
                ctx,
                new AttributeError("backolon.eval.no_attribute", [
                    this.container,
                    this.key,
                ]),
            );
        yield* callValue(
            ctx,
            this.container[this.delDunder],
            this.container,
            [this.key],
            true,
        );
    }
}

/** A reference to `container.name`. Binds `this` as well. */
export class AttrRef extends MemberRef {
    declare hasThis: true;
    declare protected getDunder: "__getattribute__";
    declare protected setDunder: "__setattr__";
    declare protected delDunder: "__delattr__";
    static {
        prototypeDefaults(this, {
            hasThis: true,
            getDunder: "__getattribute__",
            setDunder: "__setattr__",
            delDunder: "__delattr__",
        });
    }
    override get this_() {
        return this.container;
    }
}

/** A reference to `container.(key)`. Does not bind `this`. */
export class ItemRef extends MemberRef {
    declare hasThis: false;
    declare this_: undefined;
    declare protected getDunder: "__getitem__";
    declare protected setDunder: "__setitem__";
    declare protected delDunder: "__delitem__";
    static {
        prototypeDefaults(this, {
            hasThis: false,
            this_: undefined,
            getDunder: "__getitem__",
            setDunder: "__setitem__",
            delDunder: "__delitem__",
        });
    }
}

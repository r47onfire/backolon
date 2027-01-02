import { RemovableSet } from "@r47onfire/game-math";
import { freeze } from "lib0/object";
import { AttributeError, BTypeError, NameError } from "../errors/classes";
import {
    Container,
    Subscriptable,
    type Callable,
    type NO_ARGS_SIG,
} from "../obj";
import { Builtin, ONE_ARG_SIG, TWO_ARGS_SIG } from "../obj/builtin_function";
import { prototypeDefaults, type Identifier } from "../utils";
import { callValue } from "./call";
import type { Context } from "./context";
import { handleError } from "./trycatch";

const NO_PARENTS: readonly Env[] = freeze([]);

/**
 * Key-value store for managing an environment, with inheritance from parent
 * environments.
 */
export class Env implements Subscriptable, Container {
    /**
     * Names defined as constants in this scope; {@link set} refuses to change
     * them
     */
    // Lazily created: an Env is made per lambda invocation, and most
    // scopes never have constants, unshadowables, or watchers.
    #constants: Set<Identifier> | undefined;
    #unshadowables: Set<Identifier> | undefined;
    #watchers:
        | Map<Identifier, RemovableSet<Callable<typeof NO_ARGS_SIG, void>>>
        | undefined;
    /**
     * Names defined as constants in this scope; {@link set} refuses to change
     * them
     */
    get constants(): Set<Identifier> {
        return (this.#constants ??= new Set());
    }
    /**
     * Names defined as unshadowable in this scope; {@link addG} refuses to
     * shadow them
     */
    get unshadowables(): Set<Identifier> {
        return (this.#unshadowables ??= new Set());
    }
    /**
     * Handler blocks registered with {@link watch}, by variable name. The
     * handlers run (in the environment where the variable lives) whenever the
     * variable is assigned.
     */
    get watchers(): Map<
        Identifier,
        RemovableSet<Callable<typeof NO_ARGS_SIG, void>>
    > {
        return (this.#watchers ??= new Map());
    }
    /**
     * Member access prefers bindings over Javascript properties, so a module
     * member named e.g. `grammar` is not shadowed by Module's own `grammar`
     * accessor. Non-binding properties still read through.
     */
    declare __getattribute__: Builtin<typeof ONE_ARG_SIG, any>;
    /**
     * Member access on an environment looks up the bindings, following
     * inheritance.
     */
    declare __getattr__: Builtin<typeof ONE_ARG_SIG, any>;
    declare __setattr__: Builtin<typeof TWO_ARGS_SIG, any>;
    declare __getitem__: Builtin<typeof ONE_ARG_SIG, any>;
    declare __setitem__: Builtin<typeof TWO_ARGS_SIG, any>;
    declare __delattr__: Builtin<typeof ONE_ARG_SIG, any>;
    declare __delitem__: Builtin<typeof ONE_ARG_SIG, any>;
    declare __contains__: Builtin<typeof ONE_ARG_SIG, any>;

    constructor(
        /** Parent environments searched after this one, in order */
        readonly parents: readonly Env[] = NO_PARENTS,
        /** The bindings defined directly in this scope */
        readonly bindings = new Map<Identifier, any>(),
    ) {}
    /** Returns the Env in which the given variable is defined. */
    find(name: Identifier): Env | undefined {
        if (this.bindings.has(name)) {
            return this;
        }
        const p = this.parents,
            len = p.length;
        for (let i = 0; i < len; i++) {
            const result = p[i]!.find(name);
            if (result) return result;
        }
    }
    /**
     * Registers a handler block to be run whenever the named variable is
     * assigned in this environment (reactive `always`-style watchers). Returns
     * a handle that removes the watcher when called.
     */
    watch(name: Identifier, handler: Callable<typeof NO_ARGS_SIG, void>) {
        return this.watchers
            .getOrInsertComputed(name, () => new RemovableSet())
            .push(handler);
    }
    /** Look up the value, and return its value and whether it exists or not */
    getC(name: Identifier): [value: any, exists: boolean] {
        const e = this.find(name);
        if (!e) return [, false];
        return [e.bindings.get(name), true];
    }
    /**
     * Look up the value, and return its value, or undefined if it doesn't exist
     * (although undefined may itself be a valid value, so to check if it really
     * exists, use {@link getC} or {@link has}.)
     */
    get(name: Identifier): any {
        return this.getC(name)[0];
    }
    /** True if this value exists in here or any parent. */
    has(name: Identifier): boolean {
        return this.getC(name)[1];
    }
    /**
     * Defines the value in this scope. Note: bailing on trying to redefine a
     * constant is not checked here. Only {@link unshadowables} is checked
     * here.
     */
    *addG(name: Identifier, value: any, ctx: Context) {
        const exist = this.find(name);
        if (exist && exist.#unshadowables?.has(name))
            return yield* handleError(
                ctx.setScope(this),
                new BTypeError("backolon.variable.unshadowable", [name]),
            );
        this.add(name, value);
        yield* this.#runWatchers(ctx, name);
    }
    /** Like {@link addG}, but doesn't do any error checking at all. */
    add(name: Identifier, value: any) {
        this.bindings.set(name, value);
    }
    /**
     * Defines the constant in this scope (always succeeds). Note: bailing on
     * trying to reassign a constant is not checked here.
     */
    *constG(name: Identifier, value: any, ctx: Context) {
        yield* this.addG(name, value, ctx);
        this.constants.add(name);
    }
    /** Like {@link constG}, but doesn't do any error checking at all. */
    const(name: Identifier, value: any) {
        this.add(name, value);
        this.constants.add(name);
    }
    /**
     * Defines the constant in this scope that can't be shadowed (always
     * succeeds). Note: Note: bailing on trying to reassign a constant is not
     * checked here.
     */
    *reserveG(name: Identifier, value: any, ctx: Context) {
        yield* this.constG(name, value, ctx);
        this.unshadowables.add(name);
    }
    /** Like {@link reserveG}, but doesn't do any error checking at all. */
    reserve(name: Identifier, value: any) {
        this.const(name, value);
        this.unshadowables.add(name);
    }
    /**
     * Finds the scope in which this value is defined, and sets it there. If
     * there are watchers defined for the value, it runs those too.
     */
    *set(name: Identifier, value: any, ctx: Context) {
        const res = this.find(name);
        if (!res)
            return yield* handleError(
                ctx.setScope(this),
                new NameError("backolon.variable.nonexistent", [name]),
            );
        if (res.#constants?.has(name))
            return yield* handleError(
                ctx.setScope(this),
                new BTypeError("backolon.variable.readonly", [name]),
            );
        if (value?.__set_name__)
            yield* callValue(
                ctx,
                value.__set_name__,
                value,
                [name],
                true,
                false,
            );
        res.bindings.set(name, value);
        yield* this.#runWatchers(ctx, name);
    }
    /**
     * Removes the named binding from the scope that defines it. Constants
     * (including unshadowables) cannot be removed.
     */
    *delete(name: Identifier, ctx: Context) {
        const res = this.find(name);
        if (!res)
            return yield* handleError(
                ctx.setScope(this),
                new NameError("backolon.variable.nonexistent", [name]),
            );
        if (res.#constants?.has(name))
            return yield* handleError(
                ctx.setScope(this),
                new BTypeError("backolon.variable.readonly", [name]),
            );
        res.bindings.delete(name);
        yield* this.#runWatchers(ctx, name);
    }
    *#runWatchers(ctx: Context, name: Identifier) {
        const w = this.#watchers?.get(name);
        if (w) {
            for (const watcher of w) {
                yield* callValue(ctx.setScope(this), watcher, undefined, []);
            }
        }
    }

    static {
        // Force the dunder methods to be on the prototype (saves memory).
        prototypeDefaults(this, {
            __getattribute__: new Builtin(function* (
                this: Env,
                ctx,
                name: any,
            ) {
                const { 0: value, 1: exists } = this.getC(name);
                if (exists) return value;
                if (Reflect.has(this, name)) {
                    const result = Reflect.get(this, name);
                    return typeof result === "function"
                        ? result.bind(this)
                        : result;
                }
                return yield* handleError(
                    ctx,
                    new AttributeError("backolon.eval.no_attribute", [
                        this,
                        name,
                    ]),
                );
            }, ONE_ARG_SIG),
            __getattr__: new Builtin(function* (this: Env, ctx, name: any) {
                const { 0: value, 1: exists } = this.getC(name);
                if (exists) return value;
                return yield* handleError(
                    ctx,
                    new AttributeError("backolon.eval.no_attribute", [
                        this,
                        name,
                    ]),
                );
            }, ONE_ARG_SIG),
            __setattr__: new Builtin(function* (
                this: Env,
                ctx,
                name: any,
                value: any,
            ) {
                yield* this.addG(name, value, ctx);
                return value;
            }, TWO_ARGS_SIG),
            __delattr__: new Builtin(function* (this: Env, ctx, name: any) {
                yield* this.delete(name, ctx);
            }, ONE_ARG_SIG),
            __contains__: new Builtin(function* (this: Env, _ctx, name: any) {
                return this.has(name);
            }, ONE_ARG_SIG),
        });
        prototypeDefaults(this, {
            __getitem__: this.prototype.__getattr__,
            __setitem__: this.prototype.__setattr__,
            __delitem__: this.prototype.__delattr__,
        });
    }
}

let n = 0;
/**
 * Returns a new unique symbol with a unique number description (to
 * differentiate it in printouts).
 */
export const gensym = (s = "$gensym") => Symbol(s + n++);

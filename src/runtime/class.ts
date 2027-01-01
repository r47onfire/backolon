import { AttributeError, BTypeError } from "../errors/classes";
import { Nameable } from "../obj";
import {
    ARGUMENTS_SIG,
    Builtin,
    isPlainJSFunction,
    NativelyCallable,
    NO_ARGS_SIG,
    ONE_ARG_SIG,
    SIGNATURE,
    TWO_ARGS_SIG,
    type Signature,
} from "../obj/builtin_function";
import { BoundRef, Ref } from "../obj/ref";
import { defaultNamedRepr, delegateToRepr } from "../obj/repr";
import { RefWrapper } from "../obj/wrapper";
import {
    identifierRepr,
    instanceofBypassingSymbolHasInstance,
    isIdentifier,
    objectEntries,
    prototypeDefaults,
    type Identifier,
} from "../utils";
import { callValue, resolveNativeCallable } from "./call";
import type { Context } from "./context";
import type { Env } from "./env";
import { Lambda } from "./lambda";
import { handleError } from "./trycatch";
import type { BackolonVM, TaskGen } from "./vm";

/**
 * Classes defined with the `class` expression from `core:oop`, JS-close: a
 * class is a real JS constructor function, so `Name::(args)` is plain JS `new
 * Name(args)`, host `new` works, and `instanceof` works in both directions.
 * Class attributes live as ordinary JS data descriptors on the class's
 * prototype; instance own properties shadow them. There is no descriptor
 * protocol and no data/non-data distinction: a property is just a duck-typed
 * Ref value stored there (see {@link Property} and BoundRef), bound to the
 * receiver on instance access and auto-unwrapped in value position, exactly
 * like any other Ref-valued attribute. The one Pythonism kept is that Backolon
 * attribute access through the class itself (`Name.method`, `Name.attr = ...`)
 * reads and patches that same prototype namespace, bound to the class; host
 * access follows JS, where `Name.attr` is a static and the namespace is
 * `Name.prototype.attr`.
 *
 * Multiple inheritance is a dumb depth-first search, first parent first, with a
 * visited set breaking cycles and repeats: for `D(B, C)` with `B(A)` and `C(A)`
 * the search order is D, B, A, C (no C3). The search is live -- it reads the
 * bases and their prototype descriptors on every lookup -- so patching a parent
 * class later affects existing subclass instances. The JS prototype chain can
 * only follow one parent, so the first parent is the prototype for
 * `Reflect.getPrototypeOf` and statics inheritance; the other branches are
 * reached through the prototype Proxy's traps. JS `instanceof` still works for
 * every Backolon base via `Symbol.hasInstance`; for a plain JS base it works
 * when that base is on the first-parent chain (a JS base cannot be given a
 * custom `Symbol.hasInstance`), while the `isinstance` builtin follows the full
 * DFS.
 *
 * Construction runs `__init__` (found by the same DFS) with the new instance as
 * `@`, synchronously, the way a JS constructor body runs: an `__init__` that
 * would park on a promise fails with the usual async-in-sync error, and errors
 * unwind as JS throws (a surrounding `try` still catches them, but `resume` has
 * no site to resume). With no `__init__` anywhere, constructor arguments go to
 * the first plain JS base's constructor if there is one (so a class extending
 * Error constructs like Error), and are an error otherwise. A `__new__` in the
 * namespace is called first, with `@` bound to the class being constructed; it
 * must return an object, and `__init__` then runs on it if it is an instance of
 * the class. `super().__new__()` with no user `__new__` in the remaining search
 * creates a bare instance (or constructs the first remaining JS base).
 *
 * Methods are bound on access: reading a function-valued class attribute
 * through an instance or the class returns a wrapper bound to that receiver, so
 * `let m = p.method; m()` keeps `@` as `p`, unlike plain JS. The wrapper is a
 * plain JS function (host calls run synchronously) carrying a `__call__` with
 * the method's own signature, so Backolon calls run in the current task with
 * argument binding, defaults, and handlers intact. Classes stored as attributes
 * are not bound, so `p.Sub::()` still constructs an instance of `Sub`.
 * `classmethod`/`staticmethod` are likewise plain values on the prototype,
 * resolved to their bound function on access. Backolon attribute access runs a
 * property's getter/setter/deleter in the current task; host access through the
 * prototype Proxy runs them synchronously.
 */

/** A Backolon class: a JS constructor function with Backolon metadata. */
export type BackolonClass = (new (...args: any[]) => any) & {
    __name__: Identifier | undefined;
    __doc__: string | undefined;
    __bases__: any[];
    __mro__: any[];
    prototype: any;
};

/** Where synchronous invocation of a callable can find a VM and env. */
export interface InvokeMeta {
    vm?: BackolonVM;
    env?: Env;
}

interface ClassMeta {
    name: string;
    doc: string | undefined;
    bases: any[];
    invoke: InvokeMeta;
    /** The constructor function; the class value itself. */
    cls: BackolonClass;
    protoTarget: Record<Identifier, any>;
    protoProxy: any;
}

const metaByClass = new WeakMap<object, ClassMeta>();
const metaByProto = new WeakMap<object, ClassMeta>();

/** Marks a bound-method wrapper. */
const BOUND = Symbol("core:oop.boundMethod");

const metaOf = (cls: any): ClassMeta | undefined =>
    cls !== null && (typeof cls === "object" || typeof cls === "function")
        ? metaByClass.get(cls)
        : undefined;

/** Whether a value is a class defined with the `class` expression. */
export const isBackolonClass = (value: any): value is BackolonClass =>
    metaOf(value) !== undefined;

/**
 * Whether a value can be a base class: a Backolon class, or a plain JS
 * constructor (class, function, or native constructor). Lambdas, builtins, and
 * bound methods are callables, not classes.
 */
export const isClassValue = (value: any): boolean => {
    if (isBackolonClass(value)) return true;
    if (
        typeof value !== "function" ||
        value instanceof NativelyCallable ||
        value[BOUND]
    )
        return false;
    const proto = value.prototype;
    if (
        proto === null ||
        (typeof proto !== "object" && typeof proto !== "function")
    )
        return false;
    return !/^(async\s|function\s*\*)/.test(
        Function.prototype.toString.call(value),
    );
};

/** The Backolon class of an instance, if it has one. */
export const classOf = (obj: any): BackolonClass | undefined => {
    if (
        obj === null ||
        (typeof obj !== "object" && typeof obj !== "function") ||
        isBackolonClass(obj)
    )
        return undefined;
    // Visited set: cyclic bases (through __bases__ assignment) make the
    // prototype Proxy chain cycle, and this walk must still terminate.
    const visited = new Set<object>();
    let proto = Reflect.getPrototypeOf(obj);
    while (proto !== null && !visited.has(proto)) {
        visited.add(proto);
        const meta = metaByProto.get(proto);
        if (meta) return meta.cls;
        proto = Reflect.getPrototypeOf(proto);
    }
    return undefined;
};

interface DfsEntry {
    /** The class this prototype belongs to; undefined for Object.prototype. */
    cls: any;
    proto: object;
}

/**
 * The prototypes searched for an attribute of `cls`, in DFS order: each
 * Backolon class contributes its own prototype target, each JS base its
 * prototype chain (stopping where it meets a Backolon prototype, which expands
 * as that class), and Object.prototype comes last so its dunders never shadow a
 * later base's.
 */
const dfsEntries = (cls: any): DfsEntry[] => {
    const out: DfsEntry[] = [];
    const visitedClasses = new Set<any>();
    const visitedProtos = new Set<object>();
    const push = (owner: any, proto: object) => {
        if (visitedProtos.has(proto)) return;
        visitedProtos.add(proto);
        out.push({ cls: owner, proto });
    };
    const expand = (current: any) => {
        if (current === null || current === undefined) return;
        if (visitedClasses.has(current)) return;
        visitedClasses.add(current);
        const meta = metaOf(current);
        if (meta) {
            push(current, meta.protoTarget);
            for (const base of meta.bases) expand(base);
            return;
        }
        if (typeof current !== "function") return;
        let proto = current.prototype;
        while (
            proto !== null &&
            proto !== undefined &&
            proto !== Object.prototype
        ) {
            const protoMeta = metaByProto.get(proto);
            if (protoMeta) {
                expand(protoMeta.cls);
                return;
            }
            push(proto.constructor ?? current, proto);
            proto = Reflect.getPrototypeOf(proto);
        }
    };
    expand(cls);
    push(undefined, Object.prototype);
    return out;
};

/**
 * The classes in DFS order starting at `cls` (itself first), deduped, ending
 * with Object: the owners of the DFS prototypes, in order. JS bases contribute
 * their superclass chain through their prototypes' constructors.
 */
export const dfsClasses = (cls: any): any[] => [
    ...new Set(dfsEntries(cls).map((entry) => entry.cls ?? Object)),
];

interface FoundDescriptor {
    desc: PropertyDescriptor;
    owner: any;
}

// The shared default instance dunders installed on every class prototype.
// A user definition in any base wins over these defaults, wherever it sits
// in the DFS, so lookup treats a default as a fallback rather than a hit.
const defaultDunders = new Set<any>();

/**
 * Look a name up in the DFS from `cls`, optionally continuing after `after`
 * (the super() search). Returns the descriptor and its owner.
 */
const lookupDescriptor = (
    cls: any,
    name: Identifier,
    after?: any,
): FoundDescriptor | undefined => {
    const entries = dfsEntries(cls);
    let start = 0;
    if (after !== undefined) {
        let index = -1;
        for (let i = 0; i < entries.length; i++)
            if (entries[i]!.cls === after) index = i;
        if (index < 0) return undefined;
        start = index + 1;
    }
    let fallback: FoundDescriptor | undefined;
    for (let i = start; i < entries.length; i++) {
        const { cls: owner, proto } = entries[i]!;
        const desc = Reflect.getOwnPropertyDescriptor(proto, name);
        if (!desc) continue;
        // Object.prototype's defaults are the last resort: a class
        // prototype default beats them, a base definition beats both.
        if (owner === undefined && fallback) return fallback;
        if ("value" in desc && defaultDunders.has(desc.value)) {
            fallback ??= { desc, owner };
            continue;
        }
        return { desc, owner };
    }
    return fallback;
};

/** Attribute names visible on a class, in DFS order, deduped. */
export const classAttrNames = (cls: any): string[] => {
    const names = new Set<string>();
    for (const { cls: owner, proto } of dfsEntries(cls)) {
        if (owner === undefined) continue;
        for (const key of Reflect.ownKeys(proto)) {
            if (typeof key !== "string" || key === "constructor") continue;
            const desc = Reflect.getOwnPropertyDescriptor(proto, key);
            if (!desc) continue;
            if ("value" in desc && defaultDunders.has(desc.value)) continue;
            if (key === "__class__" && !("value" in desc)) continue;
            names.add(key);
        }
    }
    return [...names];
};

/**
 * The raw value behind a class attribute (for help/dir): the data value itself
 * -- a property/classmethod/staticmethod object included, unbound -- or an
 * accessor's getter. Undefined when there is no such attribute.
 */
export const lookupClassAttr = (
    cls: any,
    name: Identifier,
): { value: any; owner: any } | undefined => {
    const found = lookupDescriptor(cls, name);
    if (!found) return undefined;
    const { desc, owner } = found;
    if ("value" in desc) return { value: desc.value, owner };
    return { value: desc.get, owner };
};

/** Own attributes of an instance, as a fresh Map. */
export const instanceVars = (
    obj: any,
): Map<string | symbol, any> | undefined => {
    if (obj === null || (typeof obj !== "object" && typeof obj !== "function"))
        return undefined;
    if (!classOf(obj)) return undefined;
    return new Map(objectEntries(obj));
};

/**
 * Call a callable synchronously, the way host JS would: a Lambda runs on its
 * VM, a plain JS function or bound wrapper is applied, anything else runs on
 * the VM from `invoke` (or its `__call__`'s VM).
 */
export const invokeSync = (
    fn: any,
    thisArg: any,
    args: any[],
    invoke?: InvokeMeta,
): any => {
    if (fn instanceof Lambda)
        return fn.vm.call(fn, thisArg, args, fn.closureEnv);
    if (typeof fn === "function" && (isPlainJSFunction(fn) || fn[BOUND]))
        return Reflect.apply(fn, thisArg, args);
    const call = fn?.__call__;
    const vm = invoke?.vm ?? (call instanceof Lambda ? call.vm : undefined);
    const env =
        invoke?.env ?? (call instanceof Lambda ? call.closureEnv : undefined);
    if (vm && env) return vm.call(fn, thisArg, args, env);
    throw new BTypeError("backolon.call.not_callable", [fn]);
};

/** Call a callable in the current task, with `thisArg` as `@`. */
export function* callWithThis(
    ctx: Context,
    fn: any,
    thisArg: any,
    args: any[],
): TaskGen<any> {
    if (isPlainJSFunction(fn)) return Reflect.apply(fn, thisArg, args);
    return yield* callValue(ctx, fn, thisArg, args, true);
}

// function -> receiver -> bound object
const boundCache = new WeakMap<object, WeakMap<object, any>>();

/**
 * Wrap a function so calling it runs it with a fixed receiver, in both worlds:
 * as a plain JS function it invokes synchronously, and through its `__call__`
 * (which is how Backolon calls it) it runs in the current task under the
 * function's own signature. Classes and already-bound wrappers are returned
 * unchanged.
 */
export const bindFunction = (
    fn: any,
    receiver: any,
    invoke?: InvokeMeta,
): any => {
    if (typeof fn !== "function") return fn;
    if (
        isBackolonClass(fn) ||
        fn[BOUND] ||
        /^class[\s{]/.test(Function.prototype.toString.call(fn))
    )
        return fn;
    const cacheable =
        receiver !== null &&
        (typeof receiver === "object" || typeof receiver === "function");
    if (cacheable) {
        const hit = boundCache.get(fn)?.get(receiver);
        if (hit) return hit;
    }
    const plainJS = isPlainJSFunction(fn);
    const resolved = plainJS ? undefined : resolveNativeCallable(fn, receiver);
    if (resolved && "error" in resolved) return fn;
    const native = resolved?.native;
    const nativeThis = resolved?.parent;
    const doc = fn.__doc__;
    const wrapper: any = function (...args: any[]) {
        return invokeSync(fn, receiver, args, invoke);
    };
    const call = plainJS
        ? new Builtin(
              function* (_ctx: Context, args: any[]) {
                  return Reflect.apply(fn, receiver, args);
              },
              ARGUMENTS_SIG,
              doc,
          )
        : new Builtin(
              function* (ctx: Context, ...realArgs: any[]) {
                  return yield* native!.run(ctx, nativeThis, realArgs as any);
              },
              native![SIGNATURE] as Signature,
              doc,
          );
    call.name = fn.name;
    Object.defineProperties(wrapper, {
        [BOUND]: { value: true },
        __call__: { value: call, writable: true, configurable: true },
        __new__: {
            value: new Builtin(function* (ctx: Context) {
                return yield* handleError(
                    ctx,
                    new BTypeError("backolon.call.not_constructible", [
                        wrapper,
                    ]),
                );
            }, ARGUMENTS_SIG),
            writable: true,
            configurable: true,
        },
        __doc__: { value: doc, writable: true, configurable: true },
        name: { value: fn.name, configurable: true },
        length: {
            value: native ? native[SIGNATURE].head.length : fn.length,
            configurable: true,
        },
    });
    if (cacheable) {
        boundCache
            .getOrInsertComputed(fn, () => new WeakMap<object, any>())
            .set(receiver, wrapper);
    }
    return wrapper;
};

/** The class a receiver belongs to, for classmethod binding. */
const receiverClass = (receiver: any): any => {
    if (isBackolonClass(receiver)) return receiver;
    const protoMeta =
        receiver !== null &&
        (typeof receiver === "object" || typeof receiver === "function")
            ? metaByProto.get(receiver)
            : undefined;
    if (protoMeta) return protoMeta.cls;
    return classOf(receiver) ?? receiver?.constructor ?? receiver;
};

const isClassReceiver = (receiver: any): boolean =>
    isBackolonClass(receiver) ||
    (receiver !== null &&
        (typeof receiver === "object" || typeof receiver === "function") &&
        metaByProto.has(receiver));

/**
 * Resolve a descriptor to the value a synchronous access through `receiver`
 * produces (host access through the prototype Proxy, and internal lookups like
 * `__init__`): a classmethod/staticmethod resolves to its bound function, a
 * Ref-valued attribute (a property or any duck-typed Ref) is read through a
 * BoundRef bound to the receiver, a function data value comes back bound to it,
 * and a plain JS accessor runs with the receiver. Through the class itself a
 * Ref-valued attribute is not bound or read: `Foo.x` is the property object
 * itself.
 */
const descriptorValue = (
    desc: PropertyDescriptor,
    receiver: any,
    invoke?: InvokeMeta,
): any => {
    if ("value" in desc) {
        const value = desc.value;
        if (value instanceof ClassMethod || value instanceof StaticMethod)
            return value.bound(receiver, invoke ?? {});
        if (value instanceof Ref && !isClassReceiver(receiver))
            return invokeSync(
                value.__get__,
                instanceofBypassingSymbolHasInstance(value, Ref)
                    ? value
                    : receiver,
                [],
                value instanceof Property
                    ? {
                          vm: value.invoke.vm ?? invoke?.vm,
                          env: value.invoke.env ?? invoke?.env,
                      }
                    : invoke,
            );
        if (typeof value === "function" && (desc.configurable || desc.writable))
            return bindFunction(value, receiver, invoke);
        return value;
    }
    if (!desc.get) return undefined;
    return Reflect.apply(desc.get, receiver, []);
};

/**
 * `property(fget, fset, fdel, doc)`: a duck-typed Ref, nothing more. It is
 * stored on the class prototype as an ordinary data value; the generic
 * Ref-valued-attribute mechanism (see BoundRef) does the rest: instance access
 * binds it to the instance and auto-unwraps it in value position, assignment
 * delegates to its `__set__` instead of shadowing it with an own property, and
 * `del` delegates to its `__del__`. The `__get__`/`__set__`/`__del__` below are
 * own properties closing over this property, so when they run with `@` bound to
 * the receiver they can still reach fget/fset/fdel, which are then called with
 * that same receiver as `@`.
 *
 * Access through the class does not bind or unwrap, so `Foo.x` is this object:
 * `Foo.x.getter(f)` / `.setter(f)` / `.deleter(f)` return a copy with that part
 * replaced, and assigning the copy back (`Foo.x = Foo.x.getter(f)`) patches the
 * prototype live for existing instances. An instance own property of the same
 * name (installed host-side, or by item assignment) shadows it, as with any
 * class attribute; ordinary assignment never creates one, since it delegates to
 * the setter -- a property with no setter is simply not writable.
 */
export class Property implements Nameable {
    declare __get__: Builtin<typeof NO_ARGS_SIG, any>;
    declare __set__: Builtin<typeof ONE_ARG_SIG, any>;
    declare __del__: Builtin<typeof NO_ARGS_SIG, any>;
    declare __repr__: Builtin<typeof NO_ARGS_SIG, string>;
    declare __set_name__: Builtin<typeof ONE_ARG_SIG, void>;
    declare __name__: Identifier | undefined;
    static {
        prototypeDefaults(this, {
            __repr__: new Builtin(function* () {
                return "<property>";
            }, NO_ARGS_SIG),
            __set_name__: new Builtin(function* (this: Property, _ctx, arg) {
                if (isIdentifier(arg)) this.__name__ ??= arg;
            }, ONE_ARG_SIG),
        });
    }
    constructor(
        readonly fget: any = null,
        readonly fset: any = null,
        readonly fdel: any = null,
        readonly __doc__: string | undefined = fget?.__doc__,
        readonly invoke: InvokeMeta = {},
    ) {
        const prop = this;
        Object.defineProperties(this, {
            __get__: {
                value: new Builtin(function* (this: any, ctx) {
                    if (!prop.fget)
                        return yield* handleError(
                            ctx,
                            new AttributeError("backolon.class.no_getter", []),
                        );
                    return yield* callWithThis(ctx, prop.fget, this, []);
                }, NO_ARGS_SIG),
                writable: true,
                configurable: true,
            },
            __set__: {
                value: new Builtin(function* (this: any, ctx, value) {
                    if (!prop.fset)
                        return yield* handleError(
                            ctx,
                            new AttributeError("backolon.class.no_setter", []),
                        );
                    yield* callWithThis(ctx, prop.fset, this, [value]);
                    return value;
                }, ONE_ARG_SIG),
                writable: true,
                configurable: true,
            },
            __del__: {
                value: new Builtin(function* (this: any, ctx) {
                    if (!prop.fdel)
                        return yield* handleError(
                            ctx,
                            new AttributeError("backolon.class.no_deleter", []),
                        );
                    yield* callWithThis(ctx, prop.fdel, this, []);
                }, NO_ARGS_SIG),
                writable: true,
                configurable: true,
            },
        });
    }
    getter(fget: any) {
        return new Property(
            fget,
            this.fset,
            this.fdel,
            this.__doc__,
            this.invoke,
        );
    }
    setter(fset: any) {
        return new Property(
            this.fget,
            fset,
            this.fdel,
            this.__doc__,
            this.invoke,
        );
    }
    deleter(fdel: any) {
        return new Property(
            this.fget,
            this.fset,
            fdel,
            this.__doc__,
            this.invoke,
        );
    }
}

/**
 * `classmethod(fn)`: accessed through a class or instance, `@` is the class
 * (the subclass, when accessed through one). Stored as a plain value on the
 * prototype and resolved to the bound function on access, like a method; unlike
 * a property it binds on class access too.
 */
export class ClassMethod {
    constructor(
        readonly fn: any,
        readonly invoke: InvokeMeta = {},
    ) {}
    get __doc__(): string | undefined {
        return this.fn?.__doc__;
    }
    /** The function bound to the receiver's class. */
    bound(receiver: any, invoke: InvokeMeta): any {
        return bindFunction(this.fn, receiverClass(receiver), {
            vm: this.invoke.vm ?? invoke.vm,
            env: this.invoke.env ?? invoke.env,
        });
    }
}

/**
 * `staticmethod(fn)`: one shared wrapper bound to no receiver, however it is
 * accessed, so `@` is absent when called. It exists for memory, not semantics:
 * a plain method accessed through each instance gets a bound wrapper per
 * instance (cached in boundCache, but still one per receiver), while a
 * staticmethod is a single shared function object.
 */
export class StaticMethod {
    #wrapper: any;
    constructor(
        readonly fn: any,
        readonly invoke: InvokeMeta = {},
    ) {}
    get __doc__(): string | undefined {
        return this.fn?.__doc__;
    }
    /** The shared wrapper, bound to undefined. */
    bound(_receiver: any, invoke: InvokeMeta): any {
        return (this.#wrapper ??= bindFunction(this.fn, undefined, {
            vm: this.invoke.vm ?? invoke.vm,
            env: this.invoke.env ?? invoke.env,
        }));
    }
}

/**
 * Install a class attribute on a prototype target: always a writable,
 * enumerable, configurable data descriptor, as assignment would. Properties,
 * classmethods, and staticmethods are ordinary values; binding and unwrapping
 * happen at lookup time, not install time, so patching an attribute is just
 * replacing the value.
 */
const installAttr = (
    target: object,
    name: Identifier,
    value: any,
    _invoke: InvokeMeta,
    enumerable = true,
): void => {
    Reflect.defineProperty(target, name, {
        value,
        writable: true,
        enumerable,
        configurable: true,
    });
};

/**
 * Read a found descriptor through `receiver` in the current task. A Ref-valued
 * attribute accessed through an instance answers with a RefWrapper around a
 * BoundRef, so evaluation unwraps it by reading (in the task, where the getter
 * may park and its errors can be resumed) and an assignment target position
 * writes through it; through the class it answers with the Ref object itself.
 * Everything else resolves synchronously, as descriptorValue does.
 */
const readFound = (
    ctx: Context,
    found: FoundDescriptor,
    receiver: any,
): any => {
    if (
        "value" in found.desc &&
        found.desc.value instanceof Ref &&
        !isClassReceiver(receiver)
    )
        return new RefWrapper(new BoundRef(found.desc.value, receiver), ctx);
    return descriptorValue(found.desc, receiver, metaOf(found.owner)?.invoke);
};

/**
 * Write `value` through `receiver` against a found descriptor (or none, for a
 * fresh attribute), in the current task: a Ref-valued attribute's `__set__`
 * runs in the task, bound to the receiver, instead of the attribute being
 * shadowed by an own property; a plain JS accessor's setter runs synchronously;
 * and any other data descriptor (or no descriptor) becomes an own property
 * shadowing the class attribute.
 */
function* writeFound(
    ctx: Context,
    found: FoundDescriptor | undefined,
    receiver: any,
    name: Identifier,
    value: any,
): TaskGen<any> {
    if (
        found &&
        "value" in found.desc &&
        found.desc.value instanceof Ref &&
        !isClassReceiver(receiver)
    ) {
        yield* new BoundRef(found.desc.value, receiver).set(ctx, value);
        return value;
    }
    if (found && !("value" in found.desc)) {
        if (!found.desc.set)
            return yield* handleError(
                ctx,
                new AttributeError("backolon.class.no_setter", []),
            );
        Reflect.apply(found.desc.set, receiver, [value]);
        return value;
    }
    if (found && !found.desc.writable)
        return yield* handleError(
            ctx,
            new AttributeError("backolon.class.no_setter", []),
        );
    Reflect.defineProperty(receiver, name, {
        value,
        writable: true,
        enumerable: true,
        configurable: true,
    });
    return value;
}

/** The synchronous counterpart of {@link writeFound}, for Proxy traps. */
const writeFoundSync = (
    found: FoundDescriptor | undefined,
    receiver: any,
    name: Identifier,
    value: any,
    invoke?: InvokeMeta,
): boolean => {
    if (
        found &&
        "value" in found.desc &&
        found.desc.value instanceof Ref &&
        !isClassReceiver(receiver)
    ) {
        const refValue = found.desc.value;
        if (!refValue.__set__) return false;
        invokeSync(
            refValue.__set__,
            instanceofBypassingSymbolHasInstance(refValue, Ref)
                ? refValue
                : receiver,
            [value],
            refValue instanceof Property
                ? {
                      vm: refValue.invoke.vm ?? invoke?.vm,
                      env: refValue.invoke.env ?? invoke?.env,
                  }
                : invoke,
        );
        return true;
    }
    if (found && !("value" in found.desc)) {
        if (!found.desc.set) return false;
        Reflect.apply(found.desc.set, receiver, [value]);
        return true;
    }
    if (found && !found.desc.writable) return false;
    return Reflect.defineProperty(receiver, name, {
        value,
        writable: true,
        enumerable: true,
        configurable: true,
    });
};

/**
 * The default instance attribute protocol, installed on every class prototype
 * (a user definition in any base overrides it). Own properties shadow the class
 * namespace, missing attributes fall to `__getattr__`, and a Ref-valued
 * attribute -- own or class -- is bound to the instance and auto-unwrapped on
 * read, delegated to on write and delete, instead of being handed back or
 * shadowed. A property is the common case; any duck-typed Ref behaves the
 * same.
 */
const instanceGetAttribute = new Builtin(function* (this: any, ctx, name: any) {
    ctx.task.vm.emit("object_get_prop", [name, this]);
    const own = Reflect.getOwnPropertyDescriptor(Object(this), name);
    if (own) {
        if ("value" in own && own.value instanceof Ref)
            return new RefWrapper(new BoundRef(own.value, this), ctx);
        const result = Reflect.get(this, name);
        if (result instanceof Ref)
            return new RefWrapper(new BoundRef(result, this), ctx);
        return isPlainJSFunction(result) ? result.bind(this) : result;
    }
    const cls = classOf(this) ?? this?.constructor;
    const found = cls !== undefined ? lookupDescriptor(cls, name) : undefined;
    if (found) return readFound(ctx, found, this);
    if (name !== "__getattr__" && cls !== undefined) {
        const getattr = lookupDescriptor(cls, "__getattr__");
        if (getattr && getattr.owner !== undefined) {
            const fn = descriptorValue(
                getattr.desc,
                this,
                metaOf(getattr.owner)?.invoke,
            );
            const result = yield* callWithThis(ctx, fn, this, [name]);
            return result instanceof Ref
                ? new RefWrapper(new BoundRef(result, this), ctx)
                : result;
        }
    }
    return yield* handleError(
        ctx,
        new AttributeError("backolon.eval.no_attribute", [this, name]),
    );
}, ONE_ARG_SIG);

const instanceSetAttribute = new Builtin(function* (
    this: any,
    ctx,
    name: any,
    value: any,
) {
    ctx.task.vm.emit("object_set_prop", [name, this, value]);
    const own = Reflect.getOwnPropertyDescriptor(Object(this), name);
    if (own) {
        if ("value" in own && own.value instanceof Ref) {
            yield* new BoundRef(own.value, this).set(ctx, value);
            return value;
        }
        if (!Reflect.set(this, name, value))
            return yield* handleError(
                ctx,
                new AttributeError("backolon.class.no_setter", []),
            );
        return value;
    }
    const cls = classOf(this) ?? this?.constructor;
    const found = cls !== undefined ? lookupDescriptor(cls, name) : undefined;
    return yield* writeFound(ctx, found, this, name, value);
}, TWO_ARGS_SIG);

const instanceDelAttribute = new Builtin(function* (this: any, ctx, name: any) {
    ctx.task.vm.emit("object_del_prop", [name, this]);
    const own = Reflect.getOwnPropertyDescriptor(Object(this), name);
    if (own) {
        if ("value" in own && own.value instanceof Ref) {
            yield* new BoundRef(own.value, this).del(ctx);
            return;
        }
        if (!Reflect.deleteProperty(this, name))
            return yield* handleError(
                ctx,
                new AttributeError("backolon.class.no_deleter", []),
            );
        return;
    }
    const cls = classOf(this) ?? this?.constructor;
    const found = cls !== undefined ? lookupDescriptor(cls, name) : undefined;
    if (found && "value" in found.desc && found.desc.value instanceof Ref) {
        yield* new BoundRef(found.desc.value, this).del(ctx);
        return;
    }
    return yield* handleError(
        ctx,
        new AttributeError("backolon.eval.no_attribute", [this, name]),
    );
}, ONE_ARG_SIG);

// The default __repr__/__str__: each delegates to a user definition of the
// other (Python-style). Otherwise __repr__ names the class and lists the
// instance's own properties, <Point [x: 1, y: 2]>, while __str__ just
// names the class.
const defaultReprOrStr = (other: string, showProperties: boolean) =>
    new Builtin(function* (this: any, ctx) {
        // A direct __repr__() call goes through repr() first, so the
        // cycle/shared tracking covers this instance too.
        if (showProperties) {
            const delegated = yield* delegateToRepr(ctx, this);
            if (delegated !== undefined) return delegated;
        }
        const cls =
            classOf(this) ?? (this?.constructor as BackolonClass | undefined);
        const found =
            cls !== undefined ? lookupDescriptor(cls, other) : undefined;
        if (
            found &&
            found.owner !== undefined &&
            !("value" in found.desc && defaultDunders.has(found.desc.value))
        ) {
            const fn = descriptorValue(
                found.desc,
                this,
                metaOf(found.owner)?.invoke,
            );
            return yield* callWithThis(ctx, fn, this, []);
        }
        const name = identifierRepr(cls?.__name__ ?? cls?.name ?? "object");
        if (showProperties) return yield* defaultNamedRepr(ctx, this, name);
        return `<${name}>`;
    }, NO_ARGS_SIG);
const instanceRepr = defaultReprOrStr("__str__", true);
const instanceStr = defaultReprOrStr("__repr__", false);

for (const dunder of [
    instanceGetAttribute,
    instanceSetAttribute,
    instanceDelAttribute,
    instanceRepr,
    instanceStr,
])
    defaultDunders.add(dunder);

/** Whether `obj` is an instance of the Backolon class `meta` describes. */
const checkInstance = (obj: any, meta: ClassMeta): boolean => {
    const own = classOf(obj);
    return own !== undefined && dfsClasses(own).includes(meta.cls);
};

/** Whether `a` is `b` or a subclass of it (Backolon or JS classes). */
export const isSubclassOf = (a: any, b: any): boolean => {
    if (a === b) return isClassValue(a);
    if (typeof a !== "function" && !isBackolonClass(a)) return false;
    if (dfsClasses(a).includes(b)) return true;
    // JS classes only: the DFS already answered for Backolon classes, and
    // isPrototypeOf would walk a cyclic bases chain forever.
    return (
        typeof a === "function" &&
        typeof b === "function" &&
        !isBackolonClass(a) &&
        !isBackolonClass(b) &&
        a.prototype !== null &&
        b.prototype !== null &&
        typeof a.prototype === "object" &&
        typeof b.prototype === "object" &&
        b.prototype.isPrototypeOf(a.prototype)
    );
};

/** Whether `obj` is an instance of `cls` (Backolon or JS class). */
export const isInstanceOf = (obj: any, cls: any): boolean => {
    const meta = metaOf(cls);
    if (meta) return checkInstance(obj, meta);
    if (typeof cls !== "function") return false;
    // The DFS covers JS bases off the first-parent chain, where host
    // instanceof cannot see them.
    const own = classOf(obj);
    if (own && dfsClasses(own).includes(cls)) return true;
    return obj instanceof cls;
};

/** The first plain JS base in the DFS from `cls`, optionally after `after`. */
const firstJSBase = (cls: any, after?: any): any => {
    let past = after === undefined;
    for (const entry of dfsEntries(cls)) {
        if (!past) {
            if (entry.cls === after) past = true;
            continue;
        }
        const owner = entry.cls;
        if (
            owner !== undefined &&
            owner !== cls &&
            typeof owner === "function" &&
            !isBackolonClass(owner)
        )
            return owner;
    }
    return undefined;
};

/**
 * Run `__init__` on a fresh instance, or construct the first JS base when there
 * is no `__init__`. Returns the instance to use (a JS base construction
 * replaces the bare `this`). With `fromNew`, a missing `__init__` is fine
 * however many arguments `__new__` consumed.
 */
const runInit = (
    meta: ClassMeta,
    self: any,
    args: any[],
    newTarget: any,
    fromNew: boolean,
): any => {
    const found = lookupDescriptor(meta.cls, "__init__");
    if (found && found.owner !== undefined) {
        const init = descriptorValue(found.desc, self, meta.invoke);
        invokeSync(init, self, args, meta.invoke);
        return self;
    }
    if (!fromNew) {
        const jsBase = firstJSBase(meta.cls);
        if (jsBase !== undefined)
            return Reflect.construct(jsBase, args, newTarget);
        if (args.length > 0)
            throw new BTypeError("backolon.class.no_init", [meta.name]);
    }
    return self;
};

/** The constructor body every Backolon class shares. */
const constructInstance = (
    meta: ClassMeta,
    self: any,
    args: any[],
    newTarget: any,
): any => {
    const found = lookupDescriptor(meta.cls, "__new__");
    if (found && found.owner !== undefined) {
        const newFn = descriptorValue(found.desc, meta.cls, meta.invoke);
        const result = invokeSync(newFn, meta.cls, args, meta.invoke);
        if (
            result === null ||
            (typeof result !== "object" && typeof result !== "function")
        )
            throw new BTypeError("backolon.class.bad_new", [meta.name]);
        if (checkInstance(result, meta))
            runInit(meta, result, args, newTarget, true);
        return result;
    }
    return runInit(meta, self, args, newTarget, false);
};

/**
 * The proxy `super()` returns: attribute access continues the DFS search after
 * the defining class, bound to the receiver (an instance, or a class for
 * class-side access).
 */
export class SuperProxy {
    declare __repr__: Builtin<typeof NO_ARGS_SIG, string>;
    declare __getattribute__: Builtin<typeof ONE_ARG_SIG, any>;
    declare __setattr__: Builtin<typeof TWO_ARGS_SIG, any>;
    declare __delattr__: Builtin<typeof ONE_ARG_SIG, any>;
    declare __getitem__: Builtin<typeof ONE_ARG_SIG, any>;
    declare __setitem__: Builtin<typeof TWO_ARGS_SIG, any>;
    declare __delitem__: Builtin<typeof ONE_ARG_SIG, any>;
    constructor(
        readonly cls: any,
        readonly obj: any,
    ) {}
    /** The class whose DFS the search runs over. */
    receiverClass(): any {
        if (isBackolonClass(this.obj) || typeof this.obj === "function")
            return this.obj;
        return classOf(this.obj) ?? this.obj?.constructor;
    }
    static {
        prototypeDefaults(this, {
            __repr__: new Builtin(function* (this: SuperProxy) {
                const name =
                    this.cls?.__name__ ?? this.cls?.name ?? "<anonymous>";
                return `<super: ${name}>`;
            }, NO_ARGS_SIG),
            __getattribute__: new Builtin(function* (
                this: SuperProxy,
                ctx,
                name: any,
            ) {
                const receiverClassValue = this.receiverClass();
                if (receiverClassValue === undefined)
                    return yield* handleError(
                        ctx,
                        new BTypeError("backolon.class.super_no_class", [
                            this.obj,
                        ]),
                    );
                const found = lookupDescriptor(
                    receiverClassValue,
                    name,
                    this.cls,
                );
                if (!found) {
                    if (name === "__init__" || name === "__new__")
                        return superSynthetic(this, name);
                    return yield* handleError(
                        ctx,
                        new AttributeError("backolon.eval.no_attribute", [
                            this.obj,
                            name,
                        ]),
                    );
                }
                return readFound(ctx, found, this.obj);
            }, ONE_ARG_SIG),
            __setattr__: new Builtin(function* (
                this: SuperProxy,
                ctx,
                name: any,
                value: any,
            ) {
                const receiverClassValue = this.receiverClass();
                const found =
                    receiverClassValue !== undefined
                        ? lookupDescriptor(receiverClassValue, name, this.cls)
                        : undefined;
                return yield* writeFound(ctx, found, this.obj, name, value);
            }, TWO_ARGS_SIG),
            __delattr__: new Builtin(function* (
                this: SuperProxy,
                ctx,
                name: any,
            ) {
                const receiverClassValue = this.receiverClass();
                const found =
                    receiverClassValue !== undefined
                        ? lookupDescriptor(receiverClassValue, name, this.cls)
                        : undefined;
                if (
                    found &&
                    "value" in found.desc &&
                    found.desc.value instanceof Ref &&
                    !isClassReceiver(this.obj)
                ) {
                    yield* new BoundRef(found.desc.value, this.obj).del(ctx);
                    return;
                }
                if (Reflect.getOwnPropertyDescriptor(this.obj, name)) {
                    Reflect.deleteProperty(this.obj, name);
                    return;
                }
                return yield* handleError(
                    ctx,
                    new AttributeError("backolon.eval.no_attribute", [
                        this.obj,
                        name,
                    ]),
                );
            }, ONE_ARG_SIG),
            // Computed-key access (super().(key), ^(key)) is attribute
            // access on the proxy: there is no item space behind it.
            __getitem__: new Builtin(function* (
                this: SuperProxy,
                ctx,
                name: any,
            ) {
                return yield* callValue(
                    ctx,
                    this.__getattribute__,
                    this,
                    [name],
                    true,
                );
            }, ONE_ARG_SIG),
            __setitem__: new Builtin(function* (
                this: SuperProxy,
                ctx,
                name: any,
                value: any,
            ) {
                return yield* callValue(
                    ctx,
                    this.__setattr__,
                    this,
                    [name, value],
                    true,
                );
            }, TWO_ARGS_SIG),
            __delitem__: new Builtin(function* (
                this: SuperProxy,
                ctx,
                name: any,
            ) {
                return yield* callValue(
                    ctx,
                    this.__delattr__,
                    this,
                    [name],
                    true,
                );
            }, ONE_ARG_SIG),
        });
    }
}

/**
 * The synthesized `super().__init__` / `super().__new__` when the remaining DFS
 * defines neither: `__init__` constructs the first remaining JS base and copies
 * its own properties onto the receiver (private fields and internal slots
 * cannot transfer; a class with no `__init__` at all gets the real JS-base
 * object instead), and is a no-op taking no arguments when there is no JS base.
 * `__new__` creates a bare instance, or constructs the first remaining JS base
 * with the receiver's class as newTarget.
 */
const superSynthetic = (proxy: SuperProxy, name: string): any => {
    const receiverClassValue = proxy.receiverClass();
    const jsBase = firstJSBase(receiverClassValue, proxy.cls);
    const synthetic = new Builtin(function* (ctx: Context, args: any[]) {
        if (name === "__new__") {
            if (jsBase !== undefined)
                return Reflect.construct(jsBase, args, receiverClassValue);
            return Object.create(receiverClassValue.prototype);
        }
        if (jsBase !== undefined) {
            const made: object = Reflect.construct(
                jsBase,
                args,
                receiverClassValue,
            );
            for (const key of Reflect.ownKeys(made)) {
                const desc = Reflect.getOwnPropertyDescriptor(made, key);
                if (desc) Reflect.defineProperty(proxy.obj, key, desc);
            }
            return proxy.obj;
        }
        if (args.length > 0)
            return yield* handleError(
                ctx,
                new BTypeError("backolon.class.no_init", [
                    metaOf(receiverClassValue)?.name ??
                        receiverClassValue?.name ??
                        "<anonymous>",
                ]),
            );
        return proxy.obj;
    }, ARGUMENTS_SIG);
    synthetic.name = name;
    return synthetic;
};

/**
 * The class-side attribute protocol, installed on the constructor: own
 * constructor properties (the metadata, the dunders, host statics) first, then
 * the prototype namespace in DFS order bound to the class, then inherited
 * statics and Function.prototype. Writing patches the namespace, so it is live
 * for instances; deleting removes the class's own namespace attribute or a host
 * static.
 */
const classGetAttribute = new Builtin(function* (this: any, ctx, name: any) {
    ctx.task.vm.emit("object_get_prop", [name, this]);
    const meta = metaOf(this);
    if (meta) {
        const own = Reflect.getOwnPropertyDescriptor(meta.cls, name);
        if (own) return readFound(ctx, { desc: own, owner: meta.cls }, this);
        const found = lookupDescriptor(meta.cls, name);
        if (found) return readFound(ctx, found, this);
        if (Reflect.has(meta.cls, name)) {
            const result = Reflect.get(meta.cls, name);
            return isPlainJSFunction(result) ? result.bind(this) : result;
        }
    }
    return yield* handleError(
        ctx,
        new AttributeError("backolon.eval.no_attribute", [this, name]),
    );
}, ONE_ARG_SIG);

const classSetAttribute = new Builtin(function* (
    this: any,
    ctx,
    name: any,
    value: any,
) {
    ctx.task.vm.emit("object_set_prop", [name, this, value]);
    const meta = metaOf(this);
    if (meta && !["__mro__", "name", "length", "prototype"].includes(name)) {
        const own = Reflect.getOwnPropertyDescriptor(meta.cls, name);
        // Metadata accessors, dunders, and host statics live on the
        // constructor; everything else patches the namespace.
        if (
            own &&
            (!("value" in own) ||
                own.enumerable ||
                (typeof name === "string" && name.startsWith("__")))
        ) {
            if (Reflect.set(meta.cls, name, value)) return value;
        } else {
            installAttr(meta.protoTarget, name, value, meta.invoke);
            return value;
        }
    }
    return yield* handleError(
        ctx,
        new AttributeError("backolon.class.no_setter", []),
    );
}, TWO_ARGS_SIG);

const classDelAttribute = new Builtin(function* (this: any, ctx, name: any) {
    ctx.task.vm.emit("object_del_prop", [name, this]);
    const meta = metaOf(this);
    if (meta) {
        if (Reflect.getOwnPropertyDescriptor(meta.protoTarget, name)) {
            Reflect.deleteProperty(meta.protoTarget, name);
            return;
        }
        const own = Reflect.getOwnPropertyDescriptor(meta.cls, name);
        if (
            own?.configurable &&
            ![
                "__name__",
                "__doc__",
                "__bases__",
                "__mro__",
                "__call__",
                "__new__",
                "__repr__",
                "__str__",
                "__getattribute__",
                "__setattr__",
                "__delattr__",
                "__set_name__",
            ].includes(name)
        ) {
            Reflect.deleteProperty(meta.cls, name);
            return;
        }
    }
    return yield* handleError(
        ctx,
        new AttributeError("backolon.eval.no_attribute", [this, name]),
    );
}, ONE_ARG_SIG);

/** A non-enumerable, writable, configurable descriptor, as dunders get. */
const hidden = (value: any): PropertyDescriptor => ({
    value,
    writable: true,
    enumerable: false,
    configurable: true,
});

/**
 * Create a Backolon class from its bases, namespace attributes, and docstring.
 * The result is a JS constructor function whose prototype is a Proxy running
 * the live DFS; see the module comment for the semantics. The class starts
 * anonymous; assignment names it through `__set_name__`, like a Lambda.
 */
export const makeBackolonClass = (
    bases: any[],
    attrs: Map<Identifier, any>,
    doc: string | undefined,
    invoke: InvokeMeta,
): BackolonClass => {
    let meta: ClassMeta;
    const ctor: any = function (this: any, ...args: any[]) {
        if (!new.target)
            throw new BTypeError("backolon.class.not_callable", [meta.name]);
        return constructInstance(meta, this, args, new.target);
    };
    const protoTarget: Record<Identifier, any> = {};
    const protoProxy: any = new Proxy(protoTarget, {
        get(target, prop, receiver) {
            const self = receiver === target ? protoProxy : receiver;
            const found = lookupDescriptor(meta.cls, prop);
            if (!found) return undefined;
            return descriptorValue(
                found.desc,
                self,
                metaOf(found.owner)?.invoke ?? meta.invoke,
            );
        },
        has(_target, prop) {
            return lookupDescriptor(meta.cls, prop) !== undefined;
        },
        set(_target, prop, value, receiver) {
            // Assignment through the prototype object itself patches the
            // class namespace; assignment through an instance follows JS
            // semantics against the DFS descriptor.
            if (receiver === protoTarget || receiver === protoProxy) {
                installAttr(protoTarget, prop, value, meta.invoke);
                return true;
            }
            const found = lookupDescriptor(meta.cls, prop);
            return writeFoundSync(
                found,
                receiver,
                prop,
                value,
                (found && metaOf(found.owner)?.invoke) ?? meta.invoke,
            );
        },
        deleteProperty(_target, prop) {
            return Reflect.deleteProperty(protoTarget, prop);
        },
        ownKeys() {
            return Reflect.ownKeys(protoTarget);
        },
        getOwnPropertyDescriptor(_target, prop) {
            return Reflect.getOwnPropertyDescriptor(protoTarget, prop);
        },
        defineProperty(_target, prop, desc) {
            return Reflect.defineProperty(protoTarget, prop, desc);
        },
        getPrototypeOf() {
            const first = meta.bases[0];
            if (first === undefined) return Object.prototype;
            // Cyclic bases would make this chain cycle, and ordinary host
            // `instanceof` walks it with no visited set (the evaluator does
            // `x instanceof TailCall` on every value). Break the cycle here:
            // attribute lookup goes through the DFS, not this chain, so
            // nothing is lost by ending it at Object.prototype.
            const visited = new Set<any>();
            let current: any = first;
            while (isBackolonClass(current) && !visited.has(current)) {
                if (current === meta.cls) return Object.prototype;
                visited.add(current);
                current = metaOf(current)?.bases[0];
            }
            return metaOf(first)?.protoProxy ?? first.prototype;
        },
        setPrototypeOf() {
            return false;
        },
        preventExtensions() {
            return false;
        },
    });
    meta = {
        name: "<anonymous>",
        doc,
        bases: [...bases],
        invoke,
        cls: ctor,
        protoTarget,
        protoProxy,
    };
    metaByClass.set(ctor, meta);
    metaByProto.set(protoProxy, meta);
    metaByProto.set(protoTarget, meta);

    // The prototype: defaults first (user attributes may replace them),
    // then the class namespace.
    Object.defineProperties(protoTarget, {
        constructor: hidden(ctor),
        __class__: {
            get: () => ctor,
            enumerable: false,
            configurable: true,
        },
        __getattribute__: hidden(instanceGetAttribute),
        __setattr__: hidden(instanceSetAttribute),
        __delattr__: hidden(instanceDelAttribute),
        __repr__: hidden(instanceRepr),
        __str__: hidden(instanceStr),
    });
    for (const [key, value] of attrs)
        installAttr(protoTarget, key, value, invoke, false);

    // The constructor: a real function whose prototype is the class
    // prototype proxy, inheriting statics from the first base.
    ctor.prototype = protoProxy;
    Reflect.defineProperty(ctor, "name", {
        value: meta.name,
        configurable: true,
    });
    Reflect.setPrototypeOf(ctor, bases[0] ?? Function.prototype);
    Object.defineProperties(ctor, {
        __name__: {
            get: () => meta.name,
            set: (value: any) => {
                if (typeof value === "string") meta.name = value;
            },
            enumerable: false,
            configurable: true,
        },
        __doc__: {
            get: () => meta.doc,
            set: (value: any) => {
                meta.doc = value ?? undefined;
            },
            enumerable: false,
            configurable: true,
        },
        __bases__: {
            get: () => meta.bases,
            set: (value: any) => {
                if (Array.isArray(value) && value.every(isClassValue)) {
                    meta.bases = [...value];
                    Reflect.setPrototypeOf(
                        ctor,
                        meta.bases[0] ?? Function.prototype,
                    );
                }
            },
            enumerable: false,
            configurable: true,
        },
        __mro__: {
            get: () => dfsClasses(ctor),
            enumerable: false,
            configurable: true,
        },
        __repr__: hidden(
            new Builtin(function* () {
                return `<class ${meta.name}>`;
            }, NO_ARGS_SIG),
        ),
        __str__: hidden(
            new Builtin(function* () {
                return `<class ${meta.name}>`;
            }, NO_ARGS_SIG),
        ),
        __call__: hidden(
            new Builtin(function* (ctx: Context) {
                return yield* handleError(
                    ctx,
                    new BTypeError("backolon.class.not_callable", [meta.name]),
                );
            }, ARGUMENTS_SIG),
        ),
        // Construction is plain JS new; this only routes the construct
        // protocol (Name::()) to it, shadowing any user __new__ in the
        // namespace, which the constructor body itself consults.
        __new__: hidden(
            new Builtin(function* (ctx: Context, args: any[]) {
                ctx.task.vm.emit("construct_js_function", [ctor, args]);
                return Reflect.construct(ctor, args);
            }, ARGUMENTS_SIG),
        ),
        __getattribute__: hidden(classGetAttribute),
        __setattr__: hidden(classSetAttribute),
        __delattr__: hidden(classDelAttribute),
        // Assignment names the class, like a Lambda: `let Point = class
        // ... end` reaches here through NameRef.set.
        __set_name__: hidden(
            new Builtin(function* (_ctx: Context, arg: any) {
                meta.name = String(arg);
                Reflect.defineProperty(ctor, "name", {
                    value: meta.name,
                    configurable: true,
                });
            }, ONE_ARG_SIG),
        ),
        [Symbol.hasInstance]: hidden(function (this: any, obj: any) {
            // Inherited by a JS subclass (class Sub extends Name): answer
            // for that subclass, not for this class.
            if (
                this !== null &&
                this !== undefined &&
                this !== ctor &&
                typeof this === "function"
            )
                return instanceofBypassingSymbolHasInstance(obj, this);
            return checkInstance(obj, meta);
        }),
    });
    return ctor;
};

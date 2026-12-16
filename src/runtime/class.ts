import { AttributeError, BTypeError } from "../errors/classes";
import {
    ARGUMENTS_SIG,
    Builtin,
    NativelyCallable,
    NO_ARGS_SIG,
    ONE_ARG_SIG,
    SIGNATURE,
    TWO_ARGS_SIG,
    type Signature,
} from "../obj/builtin_function";
import {
    instanceofBypassingSymbolHasInstance,
    objectEntries,
    prototypeDefaults,
    type Identifier,
} from "../utils";
import { callValue } from "./call";
import type { Context } from "./context";
import type { Env } from "./env";
import { Lambda } from "./lambda";
import { handleError } from "./trycatch";
import type { BackolonVM, TaskGen } from "./vm";

/**
 * Classes defined in Backolon (`class Name(Base) ... end`), JS-close: a class
 * is a real JS constructor function (behind a Proxy that gives it Backolon's
 * unified class/instance namespace), so `Name::(args)` (which is plain JS `new
 * Name(args)`) and `instanceof` works in both directions. Class attributes live
 * as ordinary JS descriptors on `Name.prototype`; instance own properties
 * shadow them, prototype accessors run with the instance as receiver, and there
 * is no data/non-data descriptor distinction.
 *
 * Multiple inheritance is a dumb depth-first search, first parent first, with a
 * visited set breaking cycles and repeats: for `D(B, C)` with `B(A)` and `C(A)`
 * the search order is D, B, A, C (no C3). The search is not memoized -- it
 * reads the bases' prototype descriptors on every lookup -- so patching a
 * parent class later (adding or replacing a method) affects existing subclass
 * instances. The Javascript prototype chain itself can only follow one parent,
 * so the first parent is considered the prototype for the purposes of
 * `Reflect.getPrototypeOf()`; the other branches are reached through the
 * prototype Proxy's traps. JS `instanceof` still works for every Backolon base,
 * via `Symbol.hasInstance`; for a plain JS base it works when that base is on
 * the first-parent chain (a JS base cannot be given a custom
 * `Symbol.hasInstance`), while the `isinstance` builtin follows the full DFS.
 *
 * Construction runs `__init__` (found by the same DFS) with the new instance as
 * `@`, synchronously, the way a JS constructor body runs: an `__init__` that
 * would park on a promise fails with the usual async-in-sync error, and errors
 * it raises unwind as JS throws (a surrounding `try` still catches them, but
 * `resume` has no site to resume). With no `__init__` anywhere, constructor
 * arguments go to the first plain JS base's constructor if there is one (so
 * `class E(Error) end` constructs like Error), and are an error otherwise. A
 * `__new__` defined in the class body is called first, with `@` bound to the
 * class being constructed and the constructor arguments; it must return an
 * object, and `__init__` then runs on it if it is an instance of the class.
 * `super().__new__()` with no user `__new__` in the remaining search creates a
 * bare instance (or constructs the first remaining JS base).
 *
 * Methods are bound on access: reading a function-valued class attribute
 * through an instance (or the class) returns a wrapper bound to that receiver,
 * so `let m = p.method; m()` keeps `@` as `p`, unlike plain JS. The wrapper is
 * a plain JS function (host calls run synchronously) carrying a `__call__` with
 * the method's own signature, so Backolon calls run in the current task with
 * argument binding, defaults, and handlers intact. Classes stored as attributes
 * are not bound, so `p.Sub::()` still constructs.
 * `property`/`classmethod`/`staticmethod` install plain JS accessor descriptors
 * on the prototype; a property's getter/setter/deleter run in the current task
 * for Backolon attribute access and synchronously for host access.
 */

/** A Backolon class: a JS constructor function with Backolon metadata. */
export type BackolonClass = ((...args: any[]) => any) & {
    __name__: string;
    __doc__: string | undefined;
    __bases__: any[];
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
    ctor: Function;
    proxy: BackolonClass;
    protoTarget: Record<Identifier, any>;
    protoProxy: any;
}

const metaByClass = new WeakMap<object, ClassMeta>();
const metaByProto = new WeakMap<object, ClassMeta>();

/** Whether a value is a class defined with the `class` form. */
export const isBackolonClass = (value: any): value is BackolonClass =>
    value !== null &&
    (typeof value === "object" || typeof value === "function") &&
    metaByClass.has(value);

/**
 * Whether a value can be a base class: a Backolon class, or a plain JS
 * constructor (class, function, or native constructor). Lambdas and builtins
 * are callables, not classes.
 */
export const isClassValue = (value: any): boolean => {
    if (isBackolonClass(value)) return true;
    if (typeof value !== "function" || value instanceof NativelyCallable)
        return false;
    const proto = value.prototype;
    if (
        proto === null ||
        (typeof proto !== "object" && typeof proto !== "function")
    )
        return false;
    const src = Function.prototype.toString.call(value);
    return !/^(async\s|function\s*\*)/.test(src);
};

/** The Backolon class of an instance, if it has one. */
export const classOf = (obj: any): BackolonClass | undefined => {
    if (
        obj === null ||
        (typeof obj !== "object" && typeof obj !== "function") ||
        isBackolonClass(obj)
    )
        return undefined;
    let proto = Reflect.getPrototypeOf(obj);
    while (proto !== null) {
        const meta = metaByProto.get(proto);
        if (meta) return meta.proxy;
        proto = Reflect.getPrototypeOf(proto);
    }
    return undefined;
};

/**
 * The classes in DFS order starting at `cls` (itself first), deduped, ending
 * with Object. JS bases contribute their own superclass chain.
 */
export const dfsClasses = (cls: any): any[] => {
    const out: any[] = [];
    const visited = new Set<any>();
    const expand = (current: any) => {
        if (current === null || current === undefined) return;
        if (visited.has(current)) return;
        visited.add(current);
        out.push(current);
        const meta = metaByClass.get(current);
        if (meta) {
            for (const base of meta.bases) expand(base);
        } else if (typeof current === "function") {
            const parent = Reflect.getPrototypeOf(current);
            if (parent !== null && parent !== Function.prototype)
                expand(parent);
        }
    };
    expand(cls);
    if (!visited.has(Object)) out.push(Object);
    return out;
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
        const meta = metaByClass.get(current);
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
                expand(protoMeta.proxy);
                return;
            }
            push(current, proto);
            proto = Reflect.getPrototypeOf(proto);
        }
    };
    expand(cls);
    push(undefined, Object.prototype);
    return out;
};

interface FoundDescriptor {
    desc: PropertyDescriptor;
    owner: any;
    proto: object;
}

// The shared default __getattribute__/__setattr__/__delattr__ installed
// on every class prototype. A user definition in any base wins over
// these defaults, wherever it sits in the DFS, so lookup treats a
// default as a fallback rather than a hit.
const defaultDunders = new Set<any>();
const DEFAULT_DUNDER_NAMES = new Set([
    "__getattribute__",
    "__setattr__",
    "__delattr__",
    "__repr__",
    "__str__",
]);

/**
 * Look a name up in the DFS from `cls`, optionally continuing after `after`
 * (the super() search). Returns the descriptor and its owner.
 */
export const lookupDescriptor = (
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
        if (
            typeof name === "string" &&
            DEFAULT_DUNDER_NAMES.has(name) &&
            "value" in desc &&
            defaultDunders.has(desc.value)
        ) {
            fallback ??= { desc, owner, proto };
            continue;
        }
        return { desc, owner, proto };
    }
    return fallback;
};

/** Attribute names visible on a class, in DFS order, deduped. */
export const classAttrNames = (cls: any): string[] => {
    const names = new Set<string>();
    for (const { cls: owner, proto } of dfsEntries(cls)) {
        if (owner === undefined) continue;
        for (const key of Reflect.ownKeys(proto)) {
            if (typeof key !== "string") continue;
            const desc = Reflect.getOwnPropertyDescriptor(proto, key);
            if (desc && "value" in desc && defaultDunders.has(desc.value))
                continue;
            if (key === "__class__" && desc && !("value" in desc)) continue;
            if (
                key === "constructor" &&
                desc &&
                "value" in desc &&
                isBackolonClass(desc.value)
            )
                continue;
            names.add(key);
        }
    }
    return [...names];
};

/**
 * The raw value behind a class attribute (for help/dir): the data value, or the
 * property/classmethod/staticmethod object, or an accessor's getter. Undefined
 * when there is no such attribute.
 */
export const lookupClassAttr = (
    cls: any,
    name: Identifier,
): { value: any; owner: any } | undefined => {
    const found = lookupDescriptor(cls, name);
    if (!found) return undefined;
    const { desc, owner } = found;
    if ("value" in desc) return { value: desc.value, owner };
    const marker =
        (desc.get as any)?.[PROPERTY] ??
        (desc.get as any)?.[CLASSMETHOD] ??
        (desc.get as any)?.[STATICMETHOD];
    return { value: marker ?? desc.get, owner };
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

const PROPERTY = Symbol("core:oop.property");
const CLASSMETHOD = Symbol("core:oop.classmethod");
const STATICMETHOD = Symbol("core:oop.staticmethod");
const BOUND = Symbol("core:oop.boundMethod");

const isJSClass = (fn: any): boolean =>
    typeof fn === "function" &&
    /^class[\s{]/.test(Function.prototype.toString.call(fn));

/**
 * Call a callable synchronously, the way host JS would: a Lambda runs on its
 * VM, a plain JS function is applied, anything else with a `__call__` runs on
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
    if (typeof fn === "function" && (fn as any)[BOUND])
        return Reflect.apply(fn, thisArg, args);
    if (
        typeof fn === "function" &&
        !(fn instanceof NativelyCallable) &&
        !Object.hasOwn(fn, "__call__")
    )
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
    if (
        typeof fn === "function" &&
        !(fn instanceof NativelyCallable) &&
        !Object.hasOwn(fn, "__call__")
    )
        return Reflect.apply(fn, thisArg, args);
    return yield* callValue(ctx, fn, thisArg, args, true);
}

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
    if (isBackolonClass(fn) || isJSClass(fn) || (fn as any)[BOUND]) return fn;
    const cacheable =
        receiver !== null &&
        (typeof receiver === "object" || typeof receiver === "function");
    if (cacheable) {
        const hit = boundCache.get(fn)?.get(receiver);
        if (hit) return hit;
    }
    // Resolve the native implementation the way toNativeCallable
    // would, but synchronously: binding happens inside Proxy traps.
    let native: NativelyCallable<any, any> | undefined;
    let nativeThis: any = receiver;
    let plainJS = false;
    let current: any = fn;
    let parent: any = receiver;
    const seen = new Set<any>();
    for (;;) {
        if (seen.has(current)) return fn;
        seen.add(current);
        if (current instanceof NativelyCallable) {
            native = current;
            nativeThis = parent;
            break;
        }
        if (
            typeof current === "function" &&
            !Object.hasOwn(current, "__call__") &&
            current.__call__ === (Function.prototype as any).__call__
        ) {
            plainJS = true;
            break;
        }
        parent = current;
        current = current?.__call__;
        if (
            current === null ||
            (typeof current !== "object" && typeof current !== "function")
        )
            return fn;
    }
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
        __func__: { value: fn },
        __self__: { value: receiver },
        __doc__: { value: doc, writable: true, configurable: true },
        name: { value: fn.name, configurable: true },
        length: {
            value: native ? native[SIGNATURE].head.length : fn.length,
            configurable: true,
        },
    });
    if (cacheable) {
        let byReceiver = boundCache.get(fn);
        if (!byReceiver) boundCache.set(fn, (byReceiver = new WeakMap()));
        byReceiver.set(receiver, wrapper);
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
    if (protoMeta) return protoMeta.proxy;
    return classOf(receiver) ?? receiver?.constructor ?? receiver;
};

const isClassReceiver = (receiver: any): boolean =>
    isBackolonClass(receiver) ||
    (receiver !== null &&
        (typeof receiver === "object" || typeof receiver === "function") &&
        metaByProto.has(receiver));

/**
 * Resolve a descriptor to the value an access through `receiver` produces:
 * accessors run with the receiver, function data values come back bound to it.
 * A property accessed through the class itself produces the property object,
 * Python-style.
 */
const descriptorValue = (
    desc: PropertyDescriptor,
    receiver: any,
    invoke?: InvokeMeta,
): any => {
    if ("value" in desc) {
        const value = desc.value;
        if (typeof value === "function" && (desc.configurable || desc.writable))
            return bindFunction(value, receiver, invoke);
        return value;
    }
    const prop = (desc.get as any)?.[PROPERTY] as Property | undefined;
    if (prop && isClassReceiver(receiver)) return prop;
    if (!desc.get) return undefined;
    return Reflect.apply(desc.get, receiver, []);
};

/** The signature of a descriptor's `__get__(obj, cls = undefined)`. */
const GET_SIG: Signature<["obj", "cls"], never, [], never> = {
    head: ["obj", "cls"],
    tail: [],
    byName: {
        obj: { kind: "normal" },
        cls: { kind: "normal", opt: true },
    },
};

/**
 * `property(fget, fset, fdel, doc)`: installed on a class prototype as a plain
 * JS accessor descriptor. Reading calls fget with the instance as `@`; writing
 * calls fset; `del` calls fdel. An instance own property shadows it, as with
 * any prototype accessor. `prop.setter(f)` / `.getter(f)` / `.deleter(f)`
 * return a copy with that part replaced, Python-style.
 */
export class Property {
    declare __get__: Builtin<typeof GET_SIG, any>;
    declare __set__: Builtin<typeof TWO_ARGS_SIG, any>;
    declare __delete__: Builtin<typeof ONE_ARG_SIG, any>;
    constructor(
        readonly fget: any = null,
        readonly fset: any = null,
        readonly fdel: any = null,
        readonly __doc__: string | undefined = fget?.__doc__,
        readonly invoke: InvokeMeta = {},
    ) {}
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
    static {
        prototypeDefaults(this, {
            __get__: new Builtin(function* (
                this: Property,
                ctx,
                obj: any,
                _cls: any,
            ) {
                if (obj === null || obj === undefined) return this;
                if (!this.fget)
                    return yield* handleError(
                        ctx,
                        new AttributeError("backolon.class.no_getter", []),
                    );
                return yield* callWithThis(ctx, this.fget, obj, []);
            }, GET_SIG),
            __set__: new Builtin(function* (
                this: Property,
                ctx,
                obj: any,
                value: any,
            ) {
                if (!this.fset)
                    return yield* handleError(
                        ctx,
                        new AttributeError("backolon.class.no_setter", []),
                    );
                return yield* callWithThis(ctx, this.fset, obj, [value]);
            }, TWO_ARGS_SIG),
            __delete__: new Builtin(function* (this: Property, ctx, obj: any) {
                if (!this.fdel)
                    return yield* handleError(
                        ctx,
                        new AttributeError("backolon.class.no_deleter", []),
                    );
                return yield* callWithThis(ctx, this.fdel, obj, []);
            }, ONE_ARG_SIG),
        });
    }
}

/** `classmethod(fn)`: accessed through a class or instance, `@` is the class. */
export class ClassMethod {
    declare __get__: Builtin<typeof GET_SIG, any>;
    constructor(
        readonly fn: any,
        readonly invoke: InvokeMeta = {},
    ) {}
    get __doc__(): string | undefined {
        return this.fn?.__doc__;
    }
    static {
        prototypeDefaults(this, {
            __get__: new Builtin(function* (
                this: ClassMethod,
                _ctx,
                obj: any,
                cls: any,
            ) {
                const klass =
                    cls !== null && cls !== undefined
                        ? cls
                        : receiverClass(obj);
                return bindFunction(this.fn, klass, this.invoke);
            }, GET_SIG),
        });
    }
}

/**
 * Install a class attribute on a prototype target. The descriptor objects
 * (property/classmethod/staticmethod) become plain JS accessor descriptors;
 * anything else becomes a writable, enumerable, configurable data descriptor,
 * as assignment would.
 */
const installAttr = (
    target: object,
    name: Identifier,
    value: any,
    invoke: InvokeMeta,
    enumerable = true,
): void => {
    if (value instanceof Property) {
        const prop = value;
        const get: any = function (this: any) {
            if (isClassReceiver(this)) return prop;
            if (!prop.fget)
                throw new AttributeError("backolon.class.no_getter", []);
            return invokeSync(prop.fget, this, [], {
                vm: prop.invoke.vm ?? invoke.vm,
                env: prop.invoke.env ?? invoke.env,
            });
        };
        const set: any = function (this: any, newValue: any) {
            if (!prop.fset)
                throw new AttributeError("backolon.class.no_setter", []);
            invokeSync(prop.fset, this, [newValue], {
                vm: prop.invoke.vm ?? invoke.vm,
                env: prop.invoke.env ?? invoke.env,
            });
        };
        get[PROPERTY] = prop;
        set[PROPERTY] = prop;
        Reflect.defineProperty(target, name, {
            get,
            set,
            enumerable,
            configurable: true,
        });
        return;
    }
    if (value instanceof ClassMethod) {
        const cm = value;
        const get: any = function (this: any) {
            return bindFunction(cm.fn, receiverClass(this), {
                vm: cm.invoke.vm ?? invoke.vm,
                env: cm.invoke.env ?? invoke.env,
            });
        };
        get[CLASSMETHOD] = cm;
        Reflect.defineProperty(target, name, {
            get,
            enumerable,
            configurable: true,
        });
    } else {
        Reflect.defineProperty(target, name, {
            value,
            writable: true,
            enumerable,
            configurable: true,
        });
    }
};

/** Bind a plain JS function value to its receiver, monkey-style. */
const maybeBind = (value: any, receiver: any): any =>
    typeof value === "function" &&
    !Object.hasOwn(value, "__call__") &&
    !isBackolonClass(value) &&
    !isJSClass(value)
        ? value.bind(receiver)
        : value;

/**
 * The default instance attribute protocol, installed on every class prototype
 * (a user definition in any base overrides it). It follows plain JS semantics
 * -- own properties shadow the prototype, missing attributes fall to
 * `__getattr__` -- except that a property's getter/setter/deleter run in the
 * current task, so they may park and their errors can be resumed, where host
 * access runs them synchronously through the JS accessor.
 */
const instanceGetAttribute = new Builtin(function* (this: any, ctx, name: any) {
    ctx.task.vm.emit("object_get_prop", [name, this]);
    const own = Reflect.getOwnPropertyDescriptor(Object(this), name);
    if (own) return maybeBind(Reflect.get(this, name), this);
    const cls = classOf(this) ?? this?.constructor;
    const found = cls !== undefined ? lookupDescriptor(cls, name) : undefined;
    if (found) {
        const prop = (found.desc.get as any)?.[PROPERTY] as
            Property | undefined;
        if (prop) {
            if (!prop.fget)
                return yield* handleError(
                    ctx,
                    new AttributeError("backolon.class.no_getter", []),
                );
            return yield* callWithThis(ctx, prop.fget, this, []);
        }
        return descriptorValue(found.desc, this, metaOf(found.owner)?.invoke);
    }
    if (name !== "__getattr__" && cls !== undefined) {
        const getattr = lookupDescriptor(cls, "__getattr__");
        if (getattr && getattr.owner !== undefined) {
            const fn = descriptorValue(
                getattr.desc,
                this,
                metaOf(getattr.owner)?.invoke,
            );
            return yield* callWithThis(ctx, fn, this, [name]);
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
    if (!Reflect.getOwnPropertyDescriptor(Object(this), name)) {
        const cls = classOf(this) ?? this?.constructor;
        const found =
            cls !== undefined ? lookupDescriptor(cls, name) : undefined;
        const prop = (found?.desc.get as any)?.[PROPERTY] as
            Property | undefined;
        if (prop) {
            if (!prop.fset)
                return yield* handleError(
                    ctx,
                    new AttributeError("backolon.class.no_setter", []),
                );
            yield* callWithThis(ctx, prop.fset, this, [value]);
            return value;
        }
    }
    if (!Reflect.set(this, name, value))
        return yield* handleError(
            ctx,
            new AttributeError("backolon.class.no_setter", []),
        );
    return value;
}, TWO_ARGS_SIG);

const instanceDelAttribute = new Builtin(function* (this: any, ctx, name: any) {
    ctx.task.vm.emit("object_del_prop", [name, this]);
    if (Reflect.getOwnPropertyDescriptor(Object(this), name)) {
        if (!Reflect.deleteProperty(this, name))
            return yield* handleError(
                ctx,
                new AttributeError("backolon.class.no_deleter", []),
            );
        return;
    }
    const cls = classOf(this) ?? this?.constructor;
    const found = cls !== undefined ? lookupDescriptor(cls, name) : undefined;
    const prop = (found?.desc.get as any)?.[PROPERTY] as Property | undefined;
    if (prop) {
        if (!prop.fdel)
            return yield* handleError(
                ctx,
                new AttributeError("backolon.class.no_deleter", []),
            );
        yield* callWithThis(ctx, prop.fdel, this, []);
        return;
    }
    return yield* handleError(
        ctx,
        new AttributeError("backolon.eval.no_attribute", [this, name]),
    );
}, ONE_ARG_SIG);

// The default __repr__/__str__: each delegates to a user definition
// of the other (Python-style), and otherwise names the class.
const defaultReprOrStr = (other: string) =>
    new Builtin(function* (this: any, ctx) {
        const cls = classOf(this) ?? this?.constructor;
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
        return `<${cls?.__name__ ?? cls?.name ?? "object"}>`;
    }, NO_ARGS_SIG);
const instanceRepr = defaultReprOrStr("__str__");
const instanceStr = defaultReprOrStr("__repr__");

defaultDunders.add(instanceGetAttribute);
defaultDunders.add(instanceSetAttribute);
defaultDunders.add(instanceDelAttribute);
defaultDunders.add(instanceRepr);
defaultDunders.add(instanceStr);

const metaOf = (cls: any): ClassMeta | undefined =>
    cls !== null && (typeof cls === "object" || typeof cls === "function")
        ? metaByClass.get(cls)
        : undefined;

/** Whether `obj` is an instance of the Backolon class `meta` describes. */
const checkInstance = (obj: any, meta: ClassMeta): boolean => {
    if (obj === null || (typeof obj !== "object" && typeof obj !== "function"))
        return false;
    let proto = Reflect.getPrototypeOf(obj);
    while (proto !== null) {
        if (proto === meta.protoProxy) return true;
        proto = Reflect.getPrototypeOf(proto);
    }
    const own = classOf(obj);
    if (own) return dfsClasses(own).includes(meta.proxy);
    const classDesc = Reflect.getOwnPropertyDescriptor(obj, "__class__");
    if (classDesc && "value" in classDesc && isBackolonClass(classDesc.value))
        return dfsClasses(classDesc.value).includes(meta.proxy);
    return false;
};

/** Whether `a` is `b` or a subclass of it (Backolon or JS classes). */
export const isSubclassOf = (a: any, b: any): boolean => {
    if (a === b) return isClassValue(a);
    if (typeof a !== "function" && !isBackolonClass(a)) return false;
    if (dfsClasses(a).includes(b)) return true;
    if (
        typeof a === "function" &&
        typeof b === "function" &&
        a.prototype !== null &&
        b.prototype !== null &&
        typeof a.prototype === "object" &&
        typeof b.prototype === "object"
    )
        return b.prototype.isPrototypeOf(a.prototype);
    return false;
};

/** Whether `obj` is an instance of `cls` (Backolon or JS class). */
export const isInstanceOf = (obj: any, cls: any): boolean => {
    const meta = metaOf(cls);
    if (meta) return checkInstance(obj, meta);
    if (typeof cls !== "function" || obj === null || obj === undefined)
        return false;
    // The DFS covers JS bases off the first-parent chain, where
    // host instanceof cannot see them.
    const own = classOf(obj);
    if (own && dfsClasses(own).includes(cls)) return true;
    return obj instanceof cls;
};

/** The first plain JS base in the DFS from `cls`, if any. */
const firstJSBase = (cls: any): any => {
    for (const entry of dfsEntries(cls)) {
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
    const found = lookupDescriptor(meta.proxy, "__init__");
    if (found && found.owner !== undefined) {
        const init = descriptorValue(found.desc, self, meta.invoke);
        invokeSync(init, self, args, meta.invoke);
        return self;
    }
    if (!fromNew) {
        const jsBase = firstJSBase(meta.proxy);
        if (jsBase !== undefined)
            return Reflect.construct(
                jsBase,
                args,
                newTarget === meta.ctor ? meta.proxy : newTarget,
            );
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
    const found = lookupDescriptor(meta.proxy, "__new__");
    if (found && found.owner !== undefined) {
        const newFn = descriptorValue(found.desc, meta.proxy, meta.invoke);
        const result = invokeSync(newFn, meta.proxy, args, meta.invoke);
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
                const prop = (found.desc.get as any)?.[PROPERTY] as
                    Property | undefined;
                if (prop && !isClassReceiver(this.obj)) {
                    if (!prop.fget)
                        return yield* handleError(
                            ctx,
                            new AttributeError("backolon.class.no_getter", []),
                        );
                    return yield* callWithThis(ctx, prop.fget, this.obj, []);
                }
                return descriptorValue(
                    found.desc,
                    this.obj,
                    metaOf(found.owner)?.invoke ??
                        metaOf(receiverClassValue)?.invoke,
                );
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
                const prop = (found?.desc.get as any)?.[PROPERTY] as
                    Property | undefined;
                if (prop) {
                    if (!prop.fset)
                        return yield* handleError(
                            ctx,
                            new AttributeError("backolon.class.no_setter", []),
                        );
                    yield* callWithThis(ctx, prop.fset, this.obj, [value]);
                    return value;
                }
                if (found && !("value" in found.desc) && found.desc.set) {
                    Reflect.apply(found.desc.set, this.obj, [value]);
                    return value;
                }
                Reflect.defineProperty(this.obj, name, {
                    value,
                    writable: true,
                    enumerable: true,
                    configurable: true,
                });
                return value;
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
                const prop = (found?.desc.get as any)?.[PROPERTY] as
                    Property | undefined;
                if (prop?.fdel) {
                    yield* callWithThis(ctx, prop.fdel, this.obj, []);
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
    const entries = dfsEntries(receiverClassValue);
    let start = entries.length;
    for (let i = 0; i < entries.length; i++)
        if (entries[i]!.cls === proxy.cls) start = i + 1;
    let jsBase: any;
    for (let i = start; i < entries.length; i++) {
        const owner = entries[i]!.cls;
        if (
            owner !== undefined &&
            typeof owner === "function" &&
            !isBackolonClass(owner)
        ) {
            jsBase = owner;
            break;
        }
    }
    if (name === "__new__") {
        const created = new Builtin(function* (_ctx: Context, args: any[]) {
            if (jsBase !== undefined)
                return Reflect.construct(jsBase, args, receiverClassValue);
            return Object.create(receiverClassValue.prototype);
        }, ARGUMENTS_SIG);
        created.name = "__new__";
        return created;
    }
    const init = new Builtin(function* (ctx: Context, args: any[]) {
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
    init.name = "__init__";
    return init;
};

const SPECIAL_CLASS_PROPS = new Set([
    "__name__",
    "__doc__",
    "__bases__",
    "__mro__",
    "name",
    "length",
    "prototype",
]);

/** Own constructor properties that shadow the class namespace. */
const OWN_CLASS_DUNDERS = new Set([
    "__call__",
    "__new__",
    "__repr__",
    "__str__",
    "__getattribute__",
    "__setattr__",
    "__delattr__",
]);

/**
 * Look a static up through the bases' constructors (JS statics, and statics
 * installed with Object.defineProperty on a Backolon class), in DFS order. The
 * class namespace itself is searched first by the caller; this is only for what
 * lives on constructors.
 */
const lookupStatic = (
    meta: ClassMeta,
    name: Identifier,
    receiver: any,
    visited = new Set<any>(),
    resolve = true,
): { found: boolean; value?: any } => {
    for (const base of meta.bases) {
        if (visited.has(base)) continue;
        visited.add(base);
        const baseMeta = metaOf(base);
        if (baseMeta) {
            const desc = Reflect.getOwnPropertyDescriptor(baseMeta.ctor, name);
            if (desc && !OWN_CLASS_DUNDERS.has(name as string))
                return {
                    found: true,
                    value: resolve
                        ? descriptorValue(desc, receiver, baseMeta.invoke)
                        : undefined,
                };
            const deeper = lookupStatic(
                baseMeta,
                name,
                receiver,
                visited,
                resolve,
            );
            if (deeper.found) return deeper;
            continue;
        }
        let current: any = base;
        while (
            current !== null &&
            current !== undefined &&
            current !== Function.prototype
        ) {
            const currentMeta = metaOf(current);
            if (currentMeta) {
                const deeper = lookupStatic(
                    currentMeta,
                    name,
                    receiver,
                    visited,
                    resolve,
                );
                if (deeper.found) return deeper;
                break;
            }
            const desc = Reflect.getOwnPropertyDescriptor(current, name);
            if (desc)
                return {
                    found: true,
                    value: resolve
                        ? descriptorValue(desc, receiver, meta.invoke)
                        : undefined,
                };
            current = Reflect.getPrototypeOf(current);
        }
    }
    return { found: false };
};

/** Whether a class has an attribute, without reading it. */
const hasClassProp = (meta: ClassMeta, name: Identifier): boolean => {
    if (SPECIAL_CLASS_PROPS.has(name as string)) return true;
    if (name === "constructor") return true;
    if (Reflect.getOwnPropertyDescriptor(meta.ctor, name)) return true;
    if (lookupDescriptor(meta.proxy, name)) return true;
    if (lookupStatic(meta, name, meta.proxy, new Set(), false).found)
        return true;
    return Reflect.has(Function.prototype, name);
};

/**
 * Read an attribute through the class itself: special properties, own
 * constructor properties, then the unified namespace (the DFS over prototypes,
 * with the class as receiver), then base statics, then Function.prototype.
 */
const classGet = (meta: ClassMeta, name: Identifier, receiver: any): any => {
    const self = receiver === meta.ctor ? meta.proxy : receiver;
    switch (name) {
        case "__name__":
        case "name":
            return meta.name;
        case "__doc__":
            return meta.doc;
        case "__bases__":
            return meta.bases;
        case "__mro__":
            return dfsClasses(meta.proxy);
        case "length":
            return 0;
        case "prototype":
            return Reflect.get(meta.ctor, "prototype");
        case "constructor":
            if (!Reflect.getOwnPropertyDescriptor(meta.ctor, "constructor"))
                return Function;
            break;
    }
    const own = Reflect.getOwnPropertyDescriptor(meta.ctor, name);
    if (own) {
        if (typeof name === "symbol" || OWN_CLASS_DUNDERS.has(name as string))
            return descriptorValue(
                // Accessors on the constructor run with the class as
                // receiver; data values (the dunders) are returned
                // raw, unbound, so the call machinery sees them as-is.
                "value" in own
                    ? { ...own, writable: false, configurable: false }
                    : own,
                self,
                meta.invoke,
            );
        return descriptorValue(own, self, meta.invoke);
    }
    const found = lookupDescriptor(meta.proxy, name);
    if (found)
        return descriptorValue(
            found.desc,
            self,
            metaOf(found.owner)?.invoke ?? meta.invoke,
        );
    const stat = lookupStatic(meta, name, self);
    if (stat.found) return stat.value;
    if (Reflect.has(Function.prototype, name))
        return Reflect.get(Function.prototype, name, self);
    return undefined;
};

/** Write an attribute through the class: into the unified namespace. */
const classSet = (meta: ClassMeta, name: Identifier, value: any): boolean => {
    switch (name) {
        case "__name__":
            if (typeof value !== "string") return false;
            meta.name = value;
            return true;
        case "__doc__":
            meta.doc = value ?? undefined;
            return true;
        case "__bases__":
            if (!Array.isArray(value) || !value.every(isClassValue))
                return false;
            meta.bases = [...value];
            return true;
        case "__mro__":
        case "name":
        case "length":
        case "prototype":
            return false;
    }
    const own = Reflect.getOwnPropertyDescriptor(meta.ctor, name);
    if (own && !OWN_CLASS_DUNDERS.has(name as string)) {
        if ("value" in own) {
            if (!own.writable) return false;
            return Reflect.set(meta.ctor, name, value);
        }
        if (!own.set) return false;
        Reflect.apply(own.set, meta.proxy, [value]);
        return true;
    }
    installAttr(meta.protoTarget, name, value, meta.invoke);
    return true;
};

/** The class-side attribute protocol, installed on the constructor. */
const classGetAttribute = new Builtin(function* (this: any, ctx, name: any) {
    ctx.task.vm.emit("object_get_prop", [name, this]);
    const meta = metaOf(this);
    if (meta && hasClassProp(meta, name)) return classGet(meta, name, this);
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
    if (meta && classSet(meta, name, value)) return value;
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
        const own = Reflect.getOwnPropertyDescriptor(meta.ctor, name);
        if (own && own.configurable && !OWN_CLASS_DUNDERS.has(name)) {
            Reflect.deleteProperty(meta.ctor, name);
            return;
        }
    }
    return yield* handleError(
        ctx,
        new AttributeError("backolon.eval.no_attribute", [this, name]),
    );
}, ONE_ARG_SIG);

/**
 * Create a Backolon class from its name, bases, namespace attributes, and
 * docstring. The result is a Proxy around a JS constructor function; see the
 * module comment for the semantics.
 */
export const makeBackolonClass = (
    name: string,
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
            const found = lookupDescriptor(meta.proxy, prop);
            if (!found) return undefined;
            return descriptorValue(
                found.desc,
                self,
                metaOf(found.owner)?.invoke ?? meta.invoke,
            );
        },
        has(_target, prop) {
            return lookupDescriptor(meta.proxy, prop) !== undefined;
        },
        set(_target, prop, value, receiver) {
            const self = receiver === protoTarget ? protoProxy : receiver;
            // Assignment through the prototype object itself patches
            // the class namespace; assignment through an instance
            // follows JS semantics against the DFS descriptor.
            if (self === protoProxy) {
                installAttr(protoTarget, prop, value, meta.invoke);
                return true;
            }
            const found = lookupDescriptor(meta.proxy, prop);
            if (found && !("value" in found.desc)) {
                if (!found.desc.set) return false;
                Reflect.apply(found.desc.set, self, [value]);
                return true;
            }
            if (found && !found.desc.writable) return false;
            return Reflect.defineProperty(self, prop, {
                value,
                writable: true,
                enumerable: true,
                configurable: true,
            });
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
            return metaOf(first)?.protoProxy ?? first.prototype;
        },
        setPrototypeOf() {
            return false;
        },
        preventExtensions() {
            return false;
        },
    });
    const proxy: BackolonClass = new Proxy(ctor, {
        get(_target, prop, receiver) {
            return classGet(meta, prop, receiver);
        },
        has(_target, prop) {
            return hasClassProp(meta, prop);
        },
        set(_target, prop, value) {
            return classSet(meta, prop, value);
        },
        deleteProperty(_target, prop) {
            if (SPECIAL_CLASS_PROPS.has(prop as string)) return false;
            if (Reflect.getOwnPropertyDescriptor(protoTarget, prop))
                return Reflect.deleteProperty(protoTarget, prop);
            const own = Reflect.getOwnPropertyDescriptor(ctor, prop);
            if (
                own &&
                own.configurable &&
                !OWN_CLASS_DUNDERS.has(prop as string)
            )
                return Reflect.deleteProperty(ctor, prop);
            return true;
        },
        ownKeys() {
            const keys = new Set<Identifier>([
                ...Reflect.ownKeys(ctor),
                ...Reflect.ownKeys(protoTarget),
                "__name__",
                "__doc__",
                "__bases__",
                "__mro__",
            ]);
            return [...keys];
        },
        getOwnPropertyDescriptor(_target, prop) {
            const own = Reflect.getOwnPropertyDescriptor(ctor, prop);
            if (own) return own;
            switch (prop) {
                case "__name__":
                    return {
                        value: meta.name,
                        writable: true,
                        enumerable: false,
                        configurable: true,
                    };
                case "__doc__":
                    return {
                        value: meta.doc,
                        writable: true,
                        enumerable: false,
                        configurable: true,
                    };
                case "__bases__":
                    return {
                        value: meta.bases,
                        writable: true,
                        enumerable: false,
                        configurable: true,
                    };
                case "__mro__":
                    return {
                        value: dfsClasses(meta.proxy),
                        writable: false,
                        enumerable: false,
                        configurable: true,
                    };
            }
            return Reflect.getOwnPropertyDescriptor(protoTarget, prop);
        },
        defineProperty(_target, prop, desc) {
            // Explicit defineProperty on the class installs a static
            // on the constructor, JS-style; assignment patches the
            // unified namespace instead.
            return Reflect.defineProperty(ctor, prop, desc);
        },
        construct(_target, args, newTarget) {
            return Reflect.construct(
                ctor,
                args,
                newTarget === proxy ? ctor : newTarget,
            );
        },
        apply() {
            throw new BTypeError("backolon.class.not_callable", [meta.name]);
        },
        getPrototypeOf() {
            return meta.bases[0] ?? Function.prototype;
        },
        setPrototypeOf() {
            return false;
        },
        preventExtensions() {
            return false;
        },
    });
    meta = {
        name,
        doc,
        bases: [...bases],
        invoke,
        ctor,
        proxy,
        protoTarget,
        protoProxy,
    };
    metaByClass.set(proxy, meta);
    metaByClass.set(ctor, meta);
    metaByProto.set(protoProxy, meta);
    metaByProto.set(protoTarget, meta);

    // The prototype: defaults first (user attributes may replace
    // them), then the class namespace.
    Object.defineProperties(protoTarget, {
        constructor: {
            value: proxy,
            writable: true,
            enumerable: false,
            configurable: true,
        },
        __class__: {
            get() {
                return proxy;
            },
            enumerable: false,
            configurable: true,
        },
        __getattribute__: {
            value: instanceGetAttribute,
            writable: true,
            enumerable: false,
            configurable: true,
        },
        __setattr__: {
            value: instanceSetAttribute,
            writable: true,
            enumerable: false,
            configurable: true,
        },
        __delattr__: {
            value: instanceDelAttribute,
            writable: true,
            enumerable: false,
            configurable: true,
        },
        __repr__: {
            value: instanceRepr,
            writable: true,
            enumerable: false,
            configurable: true,
        },
        __str__: {
            value: instanceStr,
            writable: true,
            enumerable: false,
            configurable: true,
        },
    });
    for (const [key, value] of attrs)
        installAttr(protoTarget, key, value, invoke, false);

    // The constructor: a real function whose prototype is the class
    // prototype proxy, inheriting statics from the first base.
    ctor.prototype = protoProxy;
    Reflect.defineProperty(ctor, "name", { value: name, configurable: true });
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
                if (Array.isArray(value) && value.every(isClassValue))
                    meta.bases = [...value];
            },
            enumerable: false,
            configurable: true,
        },
        __mro__: {
            get: () => dfsClasses(proxy),
            enumerable: false,
            configurable: true,
        },
        __repr__: {
            value: new Builtin(function* () {
                return `<class ${meta.name}>`;
            }, NO_ARGS_SIG),
            writable: true,
            enumerable: false,
            configurable: true,
        },
        __str__: {
            value: new Builtin(function* () {
                return `<class ${meta.name}>`;
            }, NO_ARGS_SIG),
            writable: true,
            enumerable: false,
            configurable: true,
        },
        __call__: {
            value: new Builtin(function* (ctx: Context) {
                return yield* handleError(
                    ctx,
                    new BTypeError("backolon.class.not_callable", [meta.name]),
                );
            }, ARGUMENTS_SIG),
            writable: true,
            enumerable: false,
            configurable: true,
        },
        __new__: {
            // Construction is plain JS new; this only routes the
            // construct protocol (Name::()) to it, shadowing any
            // user __new__ in the namespace, which the constructor
            // body itself consults.
            value: new Builtin(function* (
                this: any,
                ctx: Context,
                args: any[],
            ) {
                ctx.task.vm.emit("construct_js_function", [proxy, args]);
                return Reflect.construct(proxy, args);
            }, ARGUMENTS_SIG),
            writable: true,
            enumerable: false,
            configurable: true,
        },
        __getattribute__: {
            value: classGetAttribute,
            writable: true,
            enumerable: false,
            configurable: true,
        },
        __setattr__: {
            value: classSetAttribute,
            writable: true,
            enumerable: false,
            configurable: true,
        },
        __delattr__: {
            value: classDelAttribute,
            writable: true,
            enumerable: false,
            configurable: true,
        },
        [Symbol.hasInstance]: {
            value: function (this: any, obj: any) {
                // Inherited by a JS subclass (class Sub extends Name):
                // answer for that subclass, not for this class.
                if (
                    this !== null &&
                    this !== undefined &&
                    this !== proxy &&
                    typeof this === "function"
                )
                    return instanceofBypassingSymbolHasInstance(obj, this);
                return checkInstance(obj, meta);
            },
            writable: true,
            enumerable: false,
            configurable: true,
        },
    });
    return proxy;
};

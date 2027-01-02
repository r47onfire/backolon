import { AnyTuple, Tuple } from "@r47onfire/game-math";
import { CSTNode, Span } from "@r47onfire/nebula";
import type { Documented } from "../doc";
import { NotImplementedError } from "../errors/classes";
import type { Context, Env, TaskGen } from "../runtime";
import {
    Identifier,
    identifierNameHelper,
    isIdentifier,
    prototypeDefaults,
} from "../utils";
import { CallableClass } from "./callable_class";
import type { HasRepr, WrapperClass } from "./protocol";

/**
 * How a callable takes its arguments: although it isn't actually implemented
 * that way for performance reasons, for all intents and purposes a call is
 * always passed a single mixed-positional-and-keyword collection/record, and
 * the signature destructures its values into into the named parameters.
 *
 * Positional arguments fill the {@link head} parameters from the front of the
 * argument list and the {@link tail} parameters from the back; whatever is left
 * between them goes to the {@link posRest} parameter, and keyword arguments fill
 * (non-rest) parameters by name, with whatever is left over going to the
 * {@link kwRest} parameter. If it's not possible to put an argument somewhere
 * (e.g. too many arguments when there isn't a positional rest parameter), an
 * error is thrown.
 *
 * The signature also drives evaluation: when a call's arguments are still raw
 * forms, {@link callValue} processes each one according to its parameter's
 * {@link ParamKind}.
 *
 * {@link callValue} passes the callee the bound values in the order: head
 * values, the positional rest collection, tail values, and the keyword rest
 * record.
 */
export interface Signature<
    H extends Identifier[] = Identifier[],
    P extends Identifier = Identifier,
    T extends Identifier[] = Identifier[],
    K extends Identifier = Identifier,
> {
    /** Lookup table mapping name to actual parameter metadata. */
    byName: Record<H[number] | P | T[number] | K, SignatureParam>;
    /** The parameters anchored to the start of the call site. */
    head: H;
    /** Binds the positional arguments left between head and tail. */
    posRest?: P;
    /** The parameters anchored to the start of the call site. */
    tail: T;
    /** Binds the keyword arguments no named parameter claimed. */
    kwRest?: K;
    /** Closure env for creating the dynamic scope for evaluating defaults in. */
    closureEnv?: Env;
}

/**
 * How a parameter's argument is supplied to it: a "normal" parameter binds the
 * argument's value; a "macro" parameter (a macro parameter) binds the
 * argument's raw form, unevaluated; a "block" parameter binds the argument's
 * form wrapped as a block -- a callable that evaluates the form in the caller's
 * scope when invoked. A lazy or block parameter cannot be given an
 * already-computed value.
 */
export type ParamKind = "normal" | "macro" | "block";

/**
 * One parameter of a {@link Signature}: one field of the call's argument record,
 * destructured into the callee's scope when the call is bound.
 */
export interface SignatureParam {
    kind: ParamKind;
    /** True if the parameter is optional */
    opt?: boolean;
    /**
     * The form that fills the parameter when no argument is given, processed
     * the same way an argument would be: evaluated for a normal parameter,
     * bound as-is for a lazy one, wrapped as a block for a block one. Only
     * meaningful when {@link SignatureParam.opt} is true.
     */
    defaultForm?: CSTNode<any>;
    /**
     * Named enum options: a mapping from an option's name to the expression for
     * it. An argument written as an option (`.name`) for this parameter is
     * filled by evaluating the mapped expression instead.
     */
    options?: Record<Identifier, CSTNode<any>>;
    /**
     * The wrapper classes a normal parameter's argument is evaluated
     * whitelisting: a wrapper of one of these classes reaches the callee
     * instead of being unwrapped on the way in. Only meaningful for a normal
     * parameter -- a macro or block parameter never evaluates its argument at
     * all.
     */
    wrappers?: readonly WrapperClass[];
    /**
     * A destructuring pattern the argument is distributed into in the callee's
     * scope instead of binding the parameter's name: a collection pattern
     * (`fn([a, b])`, `` fn([`x:]) ``) or a this form (`fn(@x)`, which assigns
     * the argument to `@x`). Only meaningful for a normal parameter of a
     * Backolon lambda, which performs the destructuring on entry; the
     * parameter's name is then only its keyword name (for `@x`) or an internal
     * placeholder (for a collection pattern).
     */
    pattern?: CSTNode<any>;
}

export type SignatureToParameters<T extends Signature> =
    T extends Signature<infer H, infer P, infer T, infer K>
        ? [
              ...AnyTuple<H, unknown>,
              ...([P] extends [never] ? [] : [unknown[]]),
              ...AnyTuple<T, unknown>,
              ...([K] extends [never] ? [] : [Record<K, unknown>]),
          ]
        : never;

/** A signature of one required parameter with the given name. */
export const oneArg = <N extends string>(
    name: N,
): Signature<[N], never, [], never> =>
    ({
        head: [name],
        tail: [],
        byName: { [name]: { kind: "normal" } },
    }) as Signature<[N], never, [], never>;

/** A signature of two required parameters with the given names. */
export const twoArgs = <A extends string, B extends string>(
    a: A,
    b: B,
): Signature<[A, B], never, [], never> =>
    ({
        head: [a, b],
        tail: [],
        byName: { [a]: { kind: "normal" }, [b]: { kind: "normal" } },
    }) as Signature<[A, B], never, [], never>;

/** The signature of a callable that takes two positional arguments. */
export const TWO_ARGS_SIG = twoArgs("a", "b");

/** The signature of a callable that takes no arguments at all. */
export const NO_ARGS_SIG: Signature<[], never, [], never> = {
    head: [],
    tail: [],
    byName: {},
};

/**
 * The signature of a binary operator: one positional parameter, `arg` (the
 * other side is passed as the `this` value).
 */
export const ONE_ARG_SIG = oneArg("arg");

/** The signature of a grammar handle: one positional parameter, `node`. */
export const ONE_NODE_SIG = oneArg("node");

/** A signature of one optional parameter with the given name. */
export const oneOptArg = <N extends string>(
    name: N,
): Signature<[N], never, [], never> =>
    ({
        head: [name],
        tail: [],
        byName: { [name]: { kind: "normal", opt: true } },
    }) as Signature<[N], never, [], never>;

/**
 * The signature of a function with one argument but it's optional and defaults
 * to undefined.
 */
export const ONE_ARG_OPT_SIG = oneOptArg("arg");

/**
 * The signature of a CST evaluation entry point (Grammar.eval, ctx.eval, and
 * their tail forms): a tree and an optional environment value. The env default
 * is a synthetic value form, which evaluates to undefined, because an optional
 * parameter otherwise defaults to null -- and null is a real environment a
 * caller may pass (''()''), distinct from omitting it (or passing ''void'').
 */
export const CST_ENV_SIG: Signature<["cst", "env"], never, [], never> = {
    head: ["cst", "env"],
    tail: [],
    byName: {
        cst: { kind: "normal" },
        env: {
            kind: "normal",
            opt: true,
            defaultForm: new CSTNode(
                new Span(new URL("backolon:signature"), 0, 0, 1, 1, 1, 1),
                "value",
                [],
            ),
        },
    },
};

/** A signature collecting every argument into one rest parameter. */
export const restArgs = <N extends string>(
    name: N,
): Signature<[], N, [], never> =>
    ({
        head: [],
        tail: [],
        posRest: name,
        byName: { [name]: { kind: "normal" } },
    }) as Signature<[], N, [], never>;

/**
 * The signature of a raw function, called through its `__call__`: every
 * argument is collected into the `arguments` positional rest parameter.
 */
export const ARGUMENTS_SIG = restArgs("arguments");

/**
 * A real function, ready to be wrapped in a {@link Builtin}: it is called with
 * the {@link Context} the call runs in, and then the call's own arguments. See
 * {@link Signature} for the order the arguments are passed.
 *
 * Note that a builtin function that is meant to _return_ a Javascript generator
 * to be usable by Backolon code, must instead return the generator _from_
 * another Javascript generator or promise. This is because any generator-like
 * return value will be interpreted as a {@link TaskGen}, and if it is directly
 * returned, the values it yields will be exhausted and fed back into it
 * immediately by the TaskGen driver loop, instead of letting the Backolon code
 * use it.
 */
export type BuiltinFunc<P extends Signature, R = unknown> = (
    ctx: Context,
    ...args: SignatureToParameters<P>
) => TaskGen<R> | PromiseLike<R> | R;

/**
 * The key a native callable's signature is read by. Signature resolution
 * reduces a callable down its `__call__` chain to the native implementation at
 * the bottom and reads the signature from there under this symbol. From a
 * Backolon script's perspective, the signature can only be implicitly defined
 * by assigning something that implements this symbol.
 */
export const SIGNATURE = Symbol("__signature__");

/**
 * Base class for anything that can be called natively. It implements
 * {@link SIGNATURE}.
 *
 * NOTE: This is a subclass of {@link CallableClass} so `typeof someCallable ===
 * "function"`.
 */
export abstract class NativelyCallable<P extends Signature, R>
    extends CallableClass
    implements Documented
{
    readonly [SIGNATURE]: P;
    /** The callable's name. */
    get name(): Identifier | undefined {
        return undefined;
    }
    set name(value: Identifier | undefined) {
        Reflect.defineProperty(this, "name", {
            value,
            writable: true,
            configurable: true,
        });
    }
    declare __doc__: string | undefined;
    /**
     * Assignment names a callable, like a {@link Lambda} or a class: the first
     * name it is assigned under sticks.
     */
    declare __set_name__: Builtin<typeof ONE_ARG_SIG, void>;
    static {
        prototypeDefaults(this, {
            __doc__: undefined,
        });
    }
    constructor(signature: P, doc?: string) {
        super();
        this[SIGNATURE] = signature;
        if (doc !== undefined) this.__doc__ = doc;
    }
    abstract run(
        ctx: Context,
        thisArg: any,
        realArgs: Tuple<any, SignatureToParameters<P>["length"]>,
    ): TaskGen<R>;
    __invoke(...args: any[]): any {
        throw new NotImplementedError();
    }
    __construct(...args: any[]): any {
        throw new NotImplementedError();
    }
}

const IS_INTERNAL = Symbol("isInternal");
/**
 * A Javascript function wrapped up as a Callable, together with the signature
 * its calls are bound and evaluated against.
 */
export class Builtin<P extends Signature, R = unknown>
    extends NativelyCallable<P, R>
    implements HasRepr
{
    constructor(
        /** @see {@link BuiltinFunc} */
        readonly func: BuiltinFunc<P, R>,
        /** @see {@link Signature} */
        signature: P,
        /** The builtin's docstring; see {@link Documented}. */
        doc?: string,
    ) {
        super(signature, doc);
    }
    /**
     * Mark this builtin as plumbing rather than a real function, which hides it
     * from tracebacks.
     */
    internal(): this {
        this[IS_INTERNAL] = true;
        return this;
    }
    get isInternal(): boolean {
        return this[IS_INTERNAL];
    }
    *run(
        ctx: Context,
        thisArg: any,
        realArgs: Tuple<any, SignatureToParameters<P>["length"]>,
    ): TaskGen<R> {
        const result = Reflect.apply(this.func, thisArg, [ctx, ...realArgs]);
        if (
            result !== null &&
            (typeof result === "object" || typeof result === "function")
        ) {
            if (typeof (result as PromiseLike<unknown>).then === "function")
                return yield result as PromiseLike<unknown>;
            if (typeof (result as TaskGen<R>).next === "function")
                return yield* result as TaskGen<R>;
        }
        return result as R;
    }
    declare __repr__: Builtin<typeof NO_ARGS_SIG, string>;
    declare [IS_INTERNAL]: boolean;
    static {
        prototypeDefaults(this, {
            [IS_INTERNAL]: false,
            // On the prototype, not an instance field: a Builtin field holding a
            // Builtin would recurse forever constructing itself.
            __repr__: new Builtin(function* (this: Builtin<any, any>) {
                return `<built-in function${identifierNameHelper(this.name)}>`;
            }, NO_ARGS_SIG),
        });
    }
}

prototypeDefaults(NativelyCallable, {
    __set_name__: new Builtin(function* (
        this: NativelyCallable<any, any>,
        _ctx,
        arg,
    ) {
        if (isIdentifier(arg)) this.name ??= arg;
    }, ONE_ARG_SIG),
});

/** Whether a value is a Javascript class (not a Backolon class). */
export const isJSClass = (value: unknown): boolean =>
    typeof value === "function" &&
    /^class[\s{]/.test(Function.prototype.toString.call(value));

/**
 * Native functions that are callable as well as constructible (or, for
 * Symbol/BigInt, callable instead of constructible), despite looking like
 * native constructors below. This is the spec's legacy list -- Array/Object/
 * String/Number/Boolean/Function/RegExp/Date, the Error family, and the three
 * Intl constructors with legacy call semantics -- plus the function
 * constructors reachable only through prototype chains, Node's Buffer, and the
 * browsers' legacy factory functions. Everything else native with a prototype
 * is constructor-only in practice: Map/Set/Promise/URL and their kin, typed
 * arrays, DOM interface objects, and so on. The tradeoff: a host that invents a
 * new callable native with a prototype gets told to use ::() until it is added
 * here, in exchange for not maintaining a list of every constructor-only native
 * every host might expose.
 */
const CALLABLE_NATIVES: ReadonlySet<Function> = new Set(
    [
        Array,
        Object,
        String,
        Number,
        Boolean,
        Function,
        RegExp,
        Date,
        Error,
        EvalError,
        RangeError,
        ReferenceError,
        SyntaxError,
        TypeError,
        URIError,
        Symbol,
        BigInt,
        Object.getPrototypeOf(function* () {}).constructor,
        Object.getPrototypeOf(async function () {}).constructor,
        Object.getPrototypeOf(async function* () {}).constructor,
        typeof Intl !== "undefined" && Intl.NumberFormat,
        typeof Intl !== "undefined" && Intl.DateTimeFormat,
        typeof Intl !== "undefined" && Intl.Collator,
        typeof WebAssembly !== "undefined" && WebAssembly.CompileError,
        typeof WebAssembly !== "undefined" && WebAssembly.LinkError,
        typeof WebAssembly !== "undefined" && WebAssembly.RuntimeError,
        (globalThis as any).SuppressedError,
        (globalThis as any).Buffer,
        (globalThis as any).Option,
        (globalThis as any).Image,
        (globalThis as any).Audio,
    ].filter((value) => typeof value === "function"),
);

/**
 * Whether a value is a native constructor that cannot be called without `new`
 * (URL, Map, Promise, ...), as opposed to a Javascript class (see
 * {@link isJSClass}) or a callable native (see CALLABLE_NATIVES). There is no
 * direct way to ask an engine this without calling the function, so this is a
 * heuristic: native code plus a prototype object. Bound constructors and Proxy
 * have no prototype and slip through; the call site converts their engine
 * TypeErrors by message instead.
 */
export const isNativeConstructor = (value: unknown): boolean => {
    if (typeof value !== "function" || CALLABLE_NATIVES.has(value))
        return false;
    const prototype = (value as Function).prototype;
    if (typeof prototype !== "object" || prototype === null) return false;
    try {
        return Function.prototype.toString
            .call(value)
            .includes("[native code]");
    } catch {
        return false;
    }
};

/**
 * Whether a value is a plain Javascript function: not a Backolon callable
 * (Lambda/Builtin), not a class (Javascript or Backolon -- a Backolon class
 * carries its own `__call__`), and not a callable object. Plain functions are
 * the ones attribute access binds to their receiver, monkey-style, and calls
 * apply directly instead of going through the `__call__` chain.
 */

export const isPlainJSFunction = (value: unknown): value is Function =>
    typeof value === "function" &&
    !(value instanceof NativelyCallable) &&
    !Object.hasOwn(value, "__call__") &&
    !isJSClass(value);

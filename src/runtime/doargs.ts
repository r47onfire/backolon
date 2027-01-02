import { CSTNode, Span } from "@r47onfire/nebula";
import { id } from "lib0/function";
import { BTypeError } from "../errors/classes";
import { StackEntryKind } from "../errors/compress";
import type { Signature, SignatureParam } from "../obj";
import { Wrapper } from "../obj/wrapper";
import { type Identifier, objectEntries } from "../utils";
import { Block } from "./block";
import type { ArgForms, Context } from "./context";
import { Env } from "./env";
import { iterateAll } from "./iterate";
import { handleError } from "./trycatch";
import type { TaskGen } from "./vm";

/**
 * The environment key a parameter's enum options are exposed under while its
 * argument is being processed, so an option form (`.name`) can find the mapping
 * it selects from.
 */
export const OPTIONS_KEY = Symbol(".options");

/**
 * Bind a call's given arguments against the callee's signature and return the
 * bound values in signature order, together with the argument forms each
 * parameter was bound from (see {@link ArgForms}; null for a computed call), so
 * a callee can find an argument's location through {@link Context.argForms}.
 * Given arguments are processed one by one according to their parameter's kind;
 * defaults fill whatever is left.
 *
 * @see {@link Signature}
 */
export function doargs<P extends Signature>(
    ctx: Context,
    sig: P,
    args: readonly CSTNode<any>[],
    computed?: false,
): TaskGen<[any[], ArgForms | null]>;
export function doargs<P extends Signature>(
    ctx: Context,
    sig: P,
    args: readonly any[],
    computed: true,
): TaskGen<[any[], ArgForms | null]>;
export function* doargs<P extends Signature>(
    ctx: Context,
    { head, tail, byName, posRest, kwRest, closureEnv }: P,
    args: readonly any[],
    computed?: boolean,
): TaskGen<any[]> {
    const nHead = head.length,
        nTail = tail.length;

    // One classified given argument. `dest` is decided by the static pass:
    // the name of the parameter the argument is bound for, `REST` when it
    // collects into the keyword rest record, or null when it goes to the
    // positional middle pool (splat items always do).
    const REST = "";
    interface Given {
        kind: "pos" | "kw" | "splat" | "kwSplat";
        /**
         * The form to evaluate (a kw argument's value form); unused when
         * computed
         */
        form: CSTNode<any>;
        /** The already-computed value; unused when not computed */
        value?: any;
        /** The keyword name, for kind "kw" with a static key */
        name?: Identifier;
        /** The key form to evaluate, for kind "kw" with a computed key */
        keyForm?: CSTNode<any>;
        /**
         * True for an empty argument (a hole between commas): claims a slot,
         * but forces the default
         */
        hole?: boolean;
        dest?: Identifier | typeof REST | null;
    }
    const given: Given[] = [];
    let firstSplat = -1,
        lastSplat = -1;
    if (computed) {
        for (let i = 0; i < args.length; i++)
            given.push({ kind: "pos", form: null as any, value: args[i] });
    } else {
        for (let i = 0; i < args.length; i++) {
            const a = args[i] as CSTNode<any>;
            if (a.type === "kw") {
                const name = staticKeyOf(a.children[0]!);
                given.push({
                    kind: "kw",
                    form: a.children[1]!,
                    name,
                    keyForm: name === undefined ? a.children[0]! : undefined,
                });
            } else if (a.type === "splat" || a.type === "splat_kw") {
                if (firstSplat < 0) firstSplat = i;
                lastSplat = i;
                given.push({
                    kind: a.type === "splat" ? "splat" : "kwSplat",
                    form: a.children[0]!,
                });
            } else if (a.type === "empty_arg")
                given.push({ kind: "pos", form: a, hole: true });
            else given.push({ kind: "pos", form: a });
        }
    }

    const claimed = new Set<Identifier>();
    const isParam = (name: Identifier) =>
        name !== posRest && name !== kwRest && Reflect.has(byName, name);

    const tbParam = (
        name: Identifier | undefined,
        location: Span | undefined,
    ) => {
        const span = location ?? ctx.callSite ?? undefined;
        return span
            ? ctx.addTraceback(name, span, StackEntryKind.PARAMETER)
            : ctx;
    };

    // ---- static pass: decide where everything goes before evaluating
    // anything, so a binding error is raised without side effects.
    // Keyword arguments claim their parameters first, wherever they appear:
    // a positional argument never takes a parameter a keyword claimed.
    for (let i = 0; i < given.length; i++) {
        const g = given[i]!;
        if (g.kind !== "kw" || g.keyForm !== undefined) continue;
        const name = g.name!;
        if (isParam(name)) {
            if (claimed.has(name))
                return yield* handleError(
                    tbParam(name, g.form.span),
                    new BTypeError("backolon.call.duplicate_argument", [name]),
                );
            claimed.add(name);
            g.dest = name;
        } else if (kwRest !== undefined) g.dest = REST;
        else
            return yield* handleError(
                tbParam(name, g.form.span),
                new BTypeError("backolon.call.unknown_keyword", [name]),
            );
    }
    // Positional arguments before the first splat anchor to the head
    // parameters, the ones after the last splat anchor to the tail
    // parameters, and the ones in between are dynamic (the middle pool).
    // With no splats every positional is in both anchor lists, and the two
    // claims meet in the middle.
    const front: Given[] = [],
        back: Given[] = [],
        middle: Given[] = [];
    for (let i = 0; i < given.length; i++) {
        const g = given[i]!;
        if (g.kind !== "pos") continue;
        if (firstSplat < 0 || i < firstSplat) front.push(g);
        if (firstSplat < 0 || i > lastSplat) back.push(g);
        if (firstSplat >= 0 && i > firstSplat && i < lastSplat) middle.push(g);
    }
    let fi = 0;
    for (let h = 0; h < nHead && fi < front.length; h++) {
        const name = head[h]!;
        if (claimed.has(name)) continue;
        const g = front[fi++]!;
        claimed.add(name);
        g.dest = name;
    }
    let bi = back.length - 1;
    for (let t = nTail - 1; t >= 0 && bi >= 0; t--) {
        const name = tail[t]!;
        if (claimed.has(name)) continue;
        const g = back[bi]!;
        if (g.dest !== undefined) break; // the two claims met
        bi--;
        claimed.add(name);
        g.dest = name;
    }
    // Unclaimed anchored arguments join the middle pool; the pool is filled
    // in source order during the evaluation pass regardless.
    for (let i = fi; i < front.length; i++)
        if (front[i]!.dest === undefined) front[i]!.dest = null;
    for (let i = 0; i <= bi; i++)
        if (back[i]!.dest === undefined) back[i]!.dest = null;
    for (let i = 0; i < middle.length; i++) middle[i]!.dest = null;
    if (firstSplat < 0 && posRest === undefined) {
        const firstTooMany = given.find((g) => g.dest === null);
        if (firstTooMany) {
            return yield* handleError(
                tbParam(undefined, firstTooMany.form?.span),
                new BTypeError("backolon.call.too_many_arguments", [args]),
            );
        }
    }

    // A computed value can never fill a lazy or block parameter; with a
    // computed call every destination is already known, so this is static.
    if (computed)
        for (let i = 0; i < given.length; i++) {
            const g = given[i]!;
            if (
                typeof g.dest === "string" &&
                g.dest !== REST &&
                byName[g.dest]!.kind !== "normal"
            )
                return yield* handleError(
                    tbParam(g.dest, undefined),
                    new BTypeError("backolon.call.lazy_computed", g.value),
                );
        }

    // ---- evaluation pass: in source order, each argument is processed the
    // way its parameter's kind demands.
    const bound = new Map<Identifier, any>();
    // Explicitly-missing (hole) argument forms by parameter, so a missing
    // required argument can blame the hole that was written for it.
    const holeForms = new Map<Identifier, CSTNode<any>>();
    const boundForms = new Map<
        Identifier,
        CSTNode<any> | readonly (CSTNode<any> | undefined)[] | undefined
    >();
    // Forms of the keyword-rest entries, in order (undefined for entries
    // that arrived through a keyword splat).
    const kwRestForms: (CSTNode<any> | undefined)[] = [];
    const pool: any[] = [];
    // Parallel to the pool: true for items that arrived as computed values
    // (a splat's items, a computed call's arguments) rather than as forms
    // processed for the rest parameter, which a macro or block rest
    // parameter cannot accept.
    const poolFromValue: boolean[] = [];
    // Parallel to the pool: the form each item came from, when it has one.
    const poolForms: (CSTNode<any> | undefined)[] = [];
    const HOLE = Symbol("hole");
    const kwRecord: Record<Identifier, any> = {};

    function* supply(
        name: Identifier | undefined,
        param: SignatureParam,
        form: CSTNode<any>,
        inEnv: Env,
        // a default form is the callee's own Backolon form, not a caller
        // form: evaluate it in Backolon mode even when the call was made
        // while evaluating a foreign grammar (a run handler's defaults)
        ownForm = false,
    ): TaskGen<any> {
        if (param.kind === "macro") return form;
        // A parameter with enum options exposes them under OPTIONS_KEY
        // while its argument is processed, so an option form can find them.
        const env =
            param.options !== undefined
                ? new Env(
                      [inEnv],
                      new Map<Identifier, any>([[OPTIONS_KEY, param.options]]),
                  )
                : inEnv;
        if (param.kind === "block") return new Block([form], env);
        const value = yield* ctx.task.eval(
            form,
            tbParam(name, form.span)
                .setScope(env)
                .setMode(ownForm ? null : ctx.mode),
            param.wrappers ?? [],
        );
        return value instanceof Wrapper ? value.asReceived() : value;
    }

    for (let i = 0; i < given.length; i++) {
        const g = given[i]!;
        if (g.kind === "kw") {
            if (g.keyForm !== undefined) {
                // A computed keyword claims its parameter dynamically, like
                // a kw-splat entry: the key is only known once evaluated.
                const key = yield* ctx.task.eval(g.keyForm, ctx, []);
                if (
                    (typeof key === "string" || typeof key === "symbol") &&
                    isParam(key)
                ) {
                    if (claimed.has(key))
                        return yield* handleError(
                            tbParam(key, g.form.span),
                            new BTypeError("backolon.call.duplicate_argument", [
                                key,
                            ]),
                        );
                    claimed.add(key);
                    boundForms.set(key, g.form);
                    bound.set(
                        key,
                        yield* supply(key, byName[key]!, g.form, ctx.scope),
                    );
                } else if (kwRest !== undefined) {
                    kwRestForms.push(g.form);
                    kwRecord[key] = yield* supply(
                        kwRest,
                        byName[kwRest]!,
                        g.form,
                        ctx.scope,
                    );
                } else
                    return yield* handleError(
                        tbParam(
                            typeof key === "string" || typeof key === "symbol"
                                ? key
                                : undefined,
                            g.form.span,
                        ),
                        new BTypeError("backolon.call.unknown_keyword", [key]),
                    );
            } else if (g.dest === REST) {
                kwRestForms.push(computed ? undefined : g.form);
                kwRecord[g.name!] = computed
                    ? g.value
                    : kwRest !== undefined
                      ? yield* supply(
                            kwRest,
                            byName[kwRest]!,
                            g.form,
                            ctx.scope,
                        )
                      : yield* ctx.task.eval(
                            g.form,
                            tbParam(g.name, g.form.span),
                            [],
                        );
            } else {
                boundForms.set(g.dest!, g.form);
                bound.set(
                    g.dest!,
                    yield* supply(g.dest!, byName[g.dest!]!, g.form, ctx.scope),
                );
            }
        } else if (g.kind === "pos") {
            if (g.dest === null || g.dest === undefined) {
                pool.push(
                    g.hole
                        ? HOLE
                        : computed
                          ? g.value
                          : posRest !== undefined
                            ? yield* supply(
                                  posRest,
                                  byName[posRest]!,
                                  g.form,
                                  ctx.scope,
                              )
                            : yield* ctx.task.eval(
                                  g.form,
                                  tbParam(undefined, g.form.span),
                                  [],
                              ),
                );
                poolFromValue.push(computed === true);
                poolForms.push(computed ? undefined : g.form);
            } else if (g.hole) {
                // the parameter is claimed, but nothing is bound for it:
                // it falls to its default below
                holeForms.set(g.dest, g.form);
            } else if (computed) bound.set(g.dest, g.value);
            else {
                boundForms.set(g.dest!, g.form);
                bound.set(
                    g.dest,
                    yield* supply(g.dest, byName[g.dest]!, g.form, ctx.scope),
                );
            }
        } else if (g.kind === "splat") {
            const value = yield* ctx.task.eval(
                g.form,
                tbParam(posRest, g.form.span),
                [],
            );
            for (const item of yield* iterateAll(
                tbParam(undefined, g.form.span),
                value,
                false,
            )) {
                pool.push(item);
                poolFromValue.push(true);
                poolForms.push(undefined);
            }
        } else {
            // kwSplat: the entries claim parameters dynamically, so a lazy
            // or block parameter can only be filled this way by mistake.
            const value = yield* ctx.task.eval(
                g.form,
                tbParam(kwRest, g.form.span),
                [],
            );
            let entries: [Identifier, any][];
            if (value instanceof Map) entries = [...value.entries()];
            else if (value !== null && typeof value === "object")
                entries = objectEntries(value);
            else
                return yield* handleError(
                    tbParam(undefined, g.form.span),
                    new BTypeError(
                        "backolon.call.kw_splat.not_a_mapping",
                        value,
                    ),
                );
            for (let e = 0; e < entries.length; e++) {
                const { 0: key, 1: v } = entries[e]!;
                if (isParam(key)) {
                    if (claimed.has(key))
                        return yield* handleError(
                            tbParam(key, g.form.span),
                            new BTypeError("backolon.call.duplicate_argument", [
                                key,
                            ]),
                        );
                    if (byName[key]!.kind !== "normal")
                        return yield* handleError(
                            tbParam(key, g.form.span),
                            new BTypeError(
                                "backolon.call.kw_splat.lazy_computed",
                                [key],
                            ),
                        );
                    claimed.add(key);
                    bound.set(key, v);
                } else if (kwRest !== undefined) {
                    if (byName[kwRest]!.kind !== "normal")
                        return yield* handleError(
                            tbParam(key, g.form.span),
                            new BTypeError(
                                "backolon.call.kw_splat.lazy_computed",
                                [key],
                            ),
                        );
                    kwRestForms.push(undefined);
                    kwRecord[key] = v;
                } else
                    return yield* handleError(
                        tbParam(key, g.form.span),
                        new BTypeError("backolon.call.unknown_keyword", [key]),
                    );
            }
        }
    }

    // Parameters the static pass could not place (a splat made the
    // positions dynamic) claim from the pool: head parameters from the
    // front, tail parameters from the back. A claim takes exactly one slot;
    // a hole in that slot leaves the parameter to its default.
    let poolFront = 0;
    function* claimFromPool(
        name: Identifier,
        fromBack: boolean,
    ): TaskGen<void> {
        claimed.add(name);
        if (poolFront >= pool.length) return; // nothing left: default
        const value = fromBack ? pool.pop() : pool[poolFront++];
        const form = fromBack ? poolForms.pop() : poolForms[poolFront - 1];
        if (fromBack) poolFromValue.pop();
        if (value === HOLE) {
            if (form !== undefined) holeForms.set(name, form);
            return; // an empty slot: default
        }
        if (byName[name]!.kind !== "normal")
            return yield* handleError(
                tbParam(name, form?.span),
                new BTypeError("backolon.call.lazy_computed", [name]),
            );
        if (form !== undefined) boundForms.set(name, form);
        bound.set(name, value);
    }
    for (let h = 0; h < nHead; h++)
        if (!claimed.has(head[h]!)) yield* claimFromPool(head[h]!, false);
    for (let t = nTail - 1; t >= 0; t--)
        if (!claimed.has(tail[t]!)) yield* claimFromPool(tail[t]!, true);
    const restValues: any[] = [];
    // A hole no parameter claimed is an explicitly missing rest argument, so just use undefined.
    for (let i = poolFront; i < pool.length; i++)
        restValues.push(pool[i] === HOLE ? undefined : pool[i]);
    if (
        posRest !== undefined &&
        byName[posRest]!.kind !== "normal" &&
        poolFromValue.slice(poolFront).some(id)
    )
        return yield* handleError(
            tbParam(
                posRest,
                poolForms.slice(poolFront).find((f) => f !== undefined)?.span,
            ),
            new BTypeError("backolon.call.lazy_computed", [posRest]),
        );
    if (restValues.length > 0 && posRest === undefined)
        return yield* handleError(
            tbParam(undefined, poolForms[poolFront]?.span),
            new BTypeError("backolon.call.too_many_arguments"),
        );

    if (posRest !== undefined && poolFront < pool.length)
        boundForms.set(posRest, poolForms.slice(poolFront));
    if (kwRest !== undefined && kwRestForms.length > 0)
        boundForms.set(kwRest, kwRestForms);

    // Whatever is still unfilled falls to its default, processed the same
    // way an argument would be, in a scope over the signature's closure
    // environment and the caller's.
    const defaultsEnv =
        closureEnv !== undefined ? new Env([closureEnv, ctx.scope]) : ctx.scope;
    function* fillDefault(name: Identifier): TaskGen<void> {
        const param = byName[name]!;
        if (!param.opt)
            return yield* handleError(
                tbParam(name, holeForms.get(name)?.span),
                new BTypeError("backolon.call.missing_argument", [name]),
            );
        if (param.defaultForm) boundForms.set(name, param.defaultForm);
        bound.set(
            name,
            param.defaultForm
                ? yield* supply(
                      name,
                      param,
                      param.defaultForm,
                      defaultsEnv,
                      true,
                  )
                : null,
        );
    }
    for (let h = 0; h < nHead; h++)
        if (!bound.has(head[h]!)) yield* fillDefault(head[h]!);
    for (let t = 0; t < nTail; t++)
        if (!bound.has(tail[t]!)) yield* fillDefault(tail[t]!);

    const out: any[] = [];
    for (let h = 0; h < nHead; h++) out.push(bound.get(head[h]!));
    if (posRest !== undefined) out.push(restValues);
    for (let t = 0; t < nTail; t++) out.push(bound.get(tail[t]!));
    if (kwRest !== undefined) out.push(kwRecord);
    return [out, computed ? null : boundForms];
}

/**
 * The key a `kw` left-hand side denotes without evaluating anything, or
 * undefined when the key is computed (a parenthesized expression, a symbol or
 * option of one, ...) and must be evaluated to be known. A bare name or integer
 * is its own text; `:name`/`::name` are the interned/unique symbol of that
 * description; a quoted or option name (`` `name ``, `.name`) is the name as a
 * string.
 */
export const staticKeyOf = (form: CSTNode<any>): Identifier | undefined => {
    const memberText = (node: CSTNode<any> | undefined) =>
        node !== undefined && (node.type === "name" || node.type === "int")
            ? leafTextOf(node)
            : undefined;
    switch (form.type) {
        case "name":
        case "int":
            return leafTextOf(form);
        case "sym": {
            const text = memberText(form.children?.[0]);
            return text === undefined ? undefined : Symbol.for(text);
        }
        case "unique_sym": {
            const text = memberText(form.children?.[0]);
            return text === undefined ? undefined : Symbol(text);
        }
        case "quote":
        case "option":
            return memberText(form.children?.[0]);
        default:
            return undefined;
    }
};

/** The text of a leaf form's innermost first child chain. */
const leafTextOf = (form: CSTNode<any>): string => {
    let node = form;
    while (node.text === null && node.children.length > 0)
        node = node.children[0]!;
    return node.text as string;
};

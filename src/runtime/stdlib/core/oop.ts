import {
    alt,
    cut,
    ignored,
    joined,
    kw,
    op,
    opt,
    rule,
    seq,
    ssep,
    yes,
} from "@r47onfire/nebula";
import { isArray } from "lib0/array";
import { BTypeError } from "../../../errors/classes";
import {
    ARGUMENTS_SIG,
    Builtin,
    ONE_ARG_SIG,
    restArgs,
    TWO_ARGS_SIG,
} from "../../../obj/builtin_function";
import type { Identifier } from "../../../utils";
import { lambdaDocstring, makeFormFunc } from "../../builtins/grammar_handlers";
import { callValue } from "../../call";
import {
    ClassMethod,
    isClassValue,
    isInstanceOf,
    isSubclassOf,
    makeBackolonClass,
    Property,
    StaticMethod,
    SuperProxy,
    type BackolonClass,
} from "../../class";
import type { Context } from "../../context";
import { Env } from "../../env";
import { THIS_KEY } from "../../lambda";
import type { PatchOp } from "../../modules/patch";
import { handleError } from "../../trycatch";
import type { BackolonVM, TaskGen } from "../../vm";
import { moduleHelper } from "../moduleHelper";

/**
 * `class(Base, ...) ... end`, as an expression: run the body in a fresh scope
 * whose bindings become the class namespace, installed as plain values on the
 * new class's prototype (see runtime/class.ts for the JS-close semantics: real
 * constructor function, depth-first multiple inheritance over Backolon and
 * plain JS bases). There is no name in the syntax; the class starts anonymous
 * and assignment names it through `__set_name__`, like a Lambda. `super` is
 * injected into the body scope (so methods close over it): zero-argument
 * `super()` continues the attribute search after this class, bound to the
 * current `@`; `super(cls, obj)` is the explicit form.
 */
const classImpl = function* (ctx: Context, node: any): TaskGen<any> {
    const bases: any[] = [];
    let body: any;
    for (const child of node.children!) {
        if (child.type === "class_bases") {
            for (const baseForm of child.children!) {
                const base = yield* ctx.task.eval(baseForm, ctx, []);
                if (!isClassValue(base))
                    return yield* handleError(
                        ctx,
                        new BTypeError("backolon.class.bad_base", [base]),
                    );
                bases.push(base);
            }
        } else body = child;
    }
    const holder: { cls?: BackolonClass } = {};
    const superBuiltin = new Builtin(
        function* (innerCtx: Context, args: any[]) {
            if (args.length === 2 && isClassValue(args[0]))
                return new SuperProxy(args[0], args[1]);
            const { 0: thisValue, 1: found } = innerCtx.env.getC(THIS_KEY);
            if (
                args.length !== 0 ||
                !holder.cls ||
                !found ||
                thisValue === undefined ||
                thisValue === null
            )
                return yield* handleError(
                    innerCtx,
                    new BTypeError("backolon.class.bad_super", [args]),
                );
            return new SuperProxy(holder.cls, thisValue);
        },
        restArgs("args"),
        `Continue the attribute search after the defining class.
''super().method()'' (shorthand: ''^method()'') calls the next class in the depth-first search order's method, bound to the same receiver. The explicit form is ''super(cls, obj)''.
.func super()
..returns {super} a proxy for the next class in the search order`,
    );
    superBuiltin.name = "super";
    const classEnv = new Env([ctx.env]);
    classEnv.add("super", superBuiltin);
    const doc = yield* lambdaDocstring(ctx, body!);
    yield* ctx.task.eval(body!, ctx.setEnv(classEnv), []);
    const attrs = new Map<Identifier, any>();
    for (const { 0: key, 1: value } of classEnv.bindings) {
        if (key === "super") continue;
        attrs.set(key, value);
        if (value?.__set_name__)
            yield* callValue(ctx, value.__set_name__, value, [key], true);
    }
    const cls = makeBackolonClass(bases, attrs, doc, {
        vm: ctx.task.vm,
        env: ctx.env,
    });
    holder.cls = cls;
    return cls;
};

/**
 * The grammar patch `use`ing this module installs: the `class` expression as a
 * block expression, plus its bases rule. Recorded on this module and applied to
 * its own grammar at creation, exactly as a `grammar()` patch from Backolon
 * code would be; importers apply it with `use`, and the docs list the rules
 * under this module.
 */
const classGrammarPatch: PatchOp[] = [
    {
        op: "addRule",
        name: "class",
        entry: {
            doc: `Creates a class, as an expression.
''let Name = class(Base1, Base2) ... end'' defines a class inheriting from Base1 and Base2 and binds it to Name (the name is inferred from the assignment, like a function). 
The bases are optional, and may be Backolon classes or plain Javascript classes.
The body runs in its own scope: ''let'' bindings become class attributes, installed as plain values on the class's prototype, and methods are ''let name = fn(...) ... end'' using ''@'' for the receiver and ''@member'' for its members. A ''@member'' parameter assigns its argument to that member, so ''let __init__ = fn(@x, @y) end'' is the whole constructor; destructuring patterns may likewise target ''^member'' forms (a bare ''^name'' form would make a block parameter; see [[fn]]).
Through some Proxy wackery, a Backolon class is also a real Javascript constructor function: construct an instance with ''Name::(args)'' (plain Javascript ''new''), which calls ''__init__'' if defined, or the first Javascript base's constructor if there is no ''__init__''.
Multiple inheritance searches depth-first, first parent first, with no memoization, so patching a parent class affects existing subclass instances. ''super()'' inside a method continues that search after the defining class, and ''^name'' is shorthand for ''super().name'' (see [[super_or_block#core:builtins.__grammar__.super_or_block]]). If the body's first element is a pure literal string, it is the class's docstring.
.parent block_expr
.injected super() - proxy continuing the attribute search after the defining class`,
            def: ssep(
                rule("blank"),
                kw("keyword", "class"),
                cut(2),
                seq(
                    opt(rule("class_bases")),
                    rule("body_exprs", kw("keyword", "end"), yes()),
                ),
            ),
            run: makeFormFunc(classImpl),
        },
    },
    {
        op: "addRule",
        name: "class_bases",
        entry: {
            doc: `The parenthesized base classes of a class expression.
.parent class`,
            def: seq(
                op("punctuation", "("),
                cut(2),
                alt(
                    joined(
                        ignored(
                            seq(
                                opt(rule("blank_sameline")),
                                rule("comma"),
                                opt(rule("blank_sameline")),
                            ),
                        ),
                        rule("expr"),
                        false,
                        false,
                    ),
                    seq(),
                ),
                op("punctuation", ")"),
            ),
        },
    },
    {
        op: "addAlt",
        rule: "block_expr",
        body: rule("class"),
    },
];

export const superBuiltin = new Builtin(
    function* (ctx, args: any[]) {
        if (args.length === 2 && isClassValue(args[0]))
            return new SuperProxy(args[0], args[1]);
        return yield* handleError(
            ctx,
            new BTypeError("backolon.class.bad_super", [args]),
        );
    },
    ARGUMENTS_SIG,
    `Continue the attribute search after a class: ''super(cls, obj).method()''.
Inside a method, the zero-argument ''super()'' form is injected by the class body and needs no arguments.
.func super(cls, obj)
..returns {super} a proxy for the next class in the search order`,
);

export const propertyBuiltin = new Builtin(
    function* (ctx, args: any[]) {
        return new Property(
            args[0] ?? null,
            args[1] ?? null,
            args[2] ?? null,
            args[3],
            { vm: ctx.task.vm, env: ctx.env },
        );
    },
    ARGUMENTS_SIG,
    `A property: a duck-typed reference (''__get__''/''__set__''/''__del__'') stored as an ordinary class attribute.
Reading the attribute through an instance auto-unwraps it, calling ''fget'' with the instance as ''@''; writing delegates to ''fset'' instead of shadowing it with an own property, and ''del'' delegates to ''fdel''. Any object with ''__get__'' and ''__set__'' stored as an attribute behaves the same way, bound to the receiver.
Access through the class does not unwrap: ''Foo.x'' is the property object itself, so ''Foo.x = Foo.x.getter(f)'' patches it live for existing instances, and ''prop.setter(f)'' / ''.getter(f)'' / ''.deleter(f)'' return a copy with that part replaced.
    let x = property(fn() @_x end, fn(v) @_x = v end)
.func property(fget, fset, fdel, doc)
..returns {property} the property object`,
);

export const classmethodBuiltin = new Builtin(
    function* (ctx, fn) {
        return new ClassMethod(fn, { vm: ctx.task.vm, env: ctx.env });
    },
    ONE_ARG_SIG,
    `A class method.
When accessed through the class or an instance, ''@'' is always the class (the subclass, when accessed through one).
.func classmethod(fn)
..param {function} fn - the method
..returns {classmethod} the classmethod object`,
);

export const staticmethodBuiltin = new Builtin(
    function* (ctx, fn) {
        return new StaticMethod(fn, { vm: ctx.task.vm, env: ctx.env });
    },
    ONE_ARG_SIG,
    `A static method: one shared function object, bound to no receiver however it is accessed, so ''@'' is absent when it is called.
A plain method accessed through an instance gets a bound wrapper per instance; a staticmethod avoids that allocation for functions that never use ''@''.
.func staticmethod(fn)
..param {function} fn - the method
..returns {staticmethod} the staticmethod object`,
);

export const issubclassBuiltin = new Builtin(
    function* (ctx, a, b) {
        const targets = isArray(b) ? b : [b];
        if (!isClassValue(a) || !targets.every(isClassValue))
            return yield* handleError(
                ctx,
                new BTypeError("backolon.class.not_a_class", [a, b]),
            );
        return targets.some((target) => isSubclassOf(a, target));
    },
    TWO_ARGS_SIG,
    `Whether a class is a subclass of another (or of any in a list).
A class counts as a subclass of itself.
Works for Backolon and Javascript classes.
.func issubclass(a, b)
..param {class} a - the class to test
..param {class | list} b - the possible base class, or a list of classes
..returns {boolean} whether a derives from b`,
);

export const isinstanceBuiltin = new Builtin(
    function* (ctx, obj, cls) {
        const targets = isArray(cls) ? cls : [cls];
        if (!targets.every(isClassValue))
            return yield* handleError(
                ctx,
                new BTypeError("backolon.class.not_a_class", [obj, cls]),
            );
        return targets.some((target) => isInstanceOf(obj, target));
    },
    TWO_ARGS_SIG,
    `Whether a value is an instance of a class (or any class in a list).
Works for Backolon and Javascript classes.
.func isinstance(obj, cls)
..param {any} obj - the value to test
..param {class | list} cls - the class, or list of classes
..returns {boolean} whether obj is an instance`,
);

export const createOopModule = (vm: BackolonVM) => {
    const mod = moduleHelper(vm, "core:oop", {
        super: superBuiltin,
        property: propertyBuiltin,
        classmethod: classmethodBuiltin,
        staticmethod: staticmethodBuiltin,
        issubclass: issubclassBuiltin,
        isinstance: isinstanceBuiltin,
    });
    mod.patches.push(...classGrammarPatch);
    // Uncomment if I ever add Backolon code for this
    // mod.includeSyntax(mod);
    return mod;
};

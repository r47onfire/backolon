import { describe, expect, test } from "bun:test";
import { backolonGrammar } from "../src";
import { evalIn, makeVMWithBuiltins } from "./utils";

let moduleCount = 0;
/**
 * Evaluate source in a fresh module that has used core:oop, so the class syntax
 * exists and the descriptor/isinstance names are in scope. Goes through
 * evalText (statement at a time), since the use() in the prelude changes how
 * the statements after it parse.
 */
const evalOop = async (
    vm: ReturnType<typeof makeVMWithBuiltins>,
    src: string,
    variables: Record<string, any> = {},
) => {
    const url = new URL(`test:///oop${moduleCount++}.bk`);
    const mod = vm.createAndCacheModule(url, null);
    for (const [name, value] of Object.entries(variables)) mod.add(name, value);
    const prelude =
        "let [`property:, `classmethod:, `staticmethod:, " +
        '`isinstance:, `issubclass:, `super:] = use import "core:oop";\n';
    return vm.evalText(mod, url, prelude + src);
};

describe("class", () => {
    test("define, construct, methods, class attributes", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let Point = class
    "A point."
    let __init__ = fn(x, y) @x = x; @y = y end
    let norm2 = fn() @x * @x + @y * @y end
    let kind = "point"
end
let p = Point::(3, 4)
[p.norm2(), p.kind, Point.__name__, Point.__doc__, p.__class__ == Point]
`,
            ),
        ).toEqual([25, "point", "Point", "A point.", true]);
    });

    test("inheritance, super(), bound methods", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let Point = class
    let __init__ = fn(x, y) @x = x; @y = y end
    let norm2 = fn() @x * @x + @y * @y end
end
let Point3 = class(Point)
    let __init__ = fn(x, y, z) super().__init__(x, y); @z = z end
    let norm2 = fn() super().norm2() + @z * @z end
end
let p = Point3::(3, 4, 12)
let m = p.norm2
[m(), issubclass(Point3, Point), issubclass(Point, Point3),
 isinstance(p, Point), isinstance(p, Point3), isinstance(5, Point)]
`,
            ),
        ).toEqual([169, true, false, true, true, false]);
    });

    test("diamond search is dumb DFS, first parent first", async () => {
        const vm = makeVMWithBuiltins();
        // Search order for D(B, C) with B(A) and C(A) is D, B, A, C:
        // B's whole subtree (including A) is searched before C, so
        // super() from B continues at A and C.who never runs, and an
        // attribute defined in both A and C resolves to A's.
        expect(
            await evalOop(
                vm,
                `
let A = class
    let who = fn() "A" end
    let x = "A"
end
let B = class(A) let who = fn() "B>" + super().who() end end
let C = class(A)
    let who = fn() "C>" + super().who() end
    let x = "C"
    let cOnly = fn() "c" end
end
let D = class(B, C) let who = fn() "D>" + super().who() end end
let d = D::()
[d.who(), d.x, d.cOnly(), isinstance(d, B), isinstance(d, C),
 isinstance(d, A), issubclass(D, C),
 [D.__mro__.0.name, D.__mro__.1.name, D.__mro__.2.name,
    D.__mro__.3.name, D.__mro__.4.name]]
`,
            ),
        ).toEqual([
            "D>B>A",
            "A",
            "c",
            true,
            true,
            true,
            true,
            ["D", "B", "A", "C", "Object"],
        ]);
    });

    test("multiple inheritance resolves first parent first", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let B = class let m = fn() "B" end end
let C = class let m = fn() "C" end end
let D = class(B, C) end
let E = class(C, B) end
[D::().m(), E::().m()]
`,
            ),
        ).toEqual(["B", "C"]);
    });

    test("patching a parent class affects existing subclass instances", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let A = class let m = fn() 1 end end
let B = class(A) end
let b = B::()
let seen = [b.m()]
A.m = fn() 2 end
seen = seen + [b.m()]
A.extra = fn() "extra" end
A.v = property(fn() 42 end)
seen = seen + [b.extra(), b.v]
del A.m
seen
`,
            ),
        ).toEqual([1, 2, "extra", 42]);
        await expect(
            evalOop(
                vm,
                "let A = class let m = fn() 1 end end\nlet B = class(A) end\nlet b = B::()\ndel A.m\nb.m()",
            ),
        ).rejects.toThrow();
    });

    test("a class is a JS constructor: host new and instanceof", async () => {
        const vm = makeVMWithBuiltins();
        const Point: any = await evalOop(
            vm,
            `
let Point = class
    let __init__ = fn(x, y) @x = x; @y = y end
    let norm2 = fn() @x * @x + @y * @y end
end
let Point3 = class(Point)
    let __init__ = fn(x, y, z) super().__init__(x, y); @z = z end
end
[Point, Point3]
`,
        );
        const [PointClass, Point3Class] = Point;
        expect(typeof PointClass).toBe("function");
        expect(PointClass.name).toBe("Point");
        const p = new PointClass(3, 4);
        expect(p.x).toBe(3);
        expect(p.norm2()).toBe(25);
        expect(p instanceof PointClass).toBeTrue();
        expect(Object.getPrototypeOf(p)).toBe(PointClass.prototype);
        expect(p.__class__).toBe(PointClass);
        expect(p.constructor).toBe(PointClass);
        // Extracted methods stay bound, host-side too.
        const m = p.norm2;
        expect(m()).toBe(25);
        const p3 = new Point3Class(3, 4, 12);
        expect(p3 instanceof Point3Class).toBeTrue();
        expect(p3 instanceof PointClass).toBeTrue();
        expect(p instanceof Point3Class).toBeFalse();
        // A JS subclass of a Backolon class constructs through it.
        class Point4 extends (PointClass as any) {
            w = 4;
            constructor(...args: any[]) {
                super(...args);
            }
        }
        const p4: any = new Point4(1, 2);
        expect(p4.norm2()).toBe(5);
        expect(p4.w).toBe(4);
        expect(p4 instanceof Point4).toBeTrue();
        expect(p4 instanceof PointClass).toBeTrue();
        expect(p instanceof Point4).toBeFalse();
        // Calling a class without constructing is an error.
        expect(() => PointClass(3, 4)).toThrow();
        expect(evalIn(vm, "callable(Point)", { Point: PointClass })).toBeTrue();
    });

    test("host instanceof works for every Backolon base", async () => {
        const vm = makeVMWithBuiltins();
        const [A, B, C, D]: any[] = await evalOop(
            vm,
            `
let A = class end
let B = class(A) end
let C = class(A) end
let D = class(B, C) end
[A, B, C, D]
`,
        );
        const d = new D();
        expect(d instanceof D).toBeTrue();
        expect(d instanceof B).toBeTrue();
        // C is not on the first-parent prototype chain; Symbol.hasInstance
        // on the Backolon base answers for the full DFS anyway.
        expect(d instanceof C).toBeTrue();
        expect(d instanceof A).toBeTrue();
        expect(new B() instanceof C).toBeFalse();
    });

    test("plain JS bases", async () => {
        class Widget {
            n: string;
            #secret = 42;
            constructor(n: string) {
                this.n = n;
            }
            greet() {
                return "hi " + this.n;
            }
            secret() {
                return this.#secret;
            }
            static make() {
                return "made";
            }
        }
        const vm = makeVMWithBuiltins();
        // No __init__: constructor arguments go to the JS base, so
        // private fields are installed.
        expect(
            await evalOop(
                vm,
                `
let W = class(Widget) end
let w = W::("bob")
[w.n, w.greet(), w.secret(), isinstance(w, Widget),
 issubclass(W, Widget), W.make()]
`,
                { Widget },
            ),
        ).toEqual(["bob", "hi bob", 42, true, true, "made"]);
        const W: any = await evalOop(vm, "let W = class(Widget) end\nW", {
            Widget,
        });
        const w = new W("ann");
        expect(w.greet()).toBe("hi ann");
        expect(w instanceof W).toBeTrue();
        expect(w instanceof Widget).toBeTrue();
        // With __init__, super().__init__ constructs the JS base and
        // copies its own properties onto the instance.
        expect(
            await evalOop(
                vm,
                `
let W = class(Widget)
    let __init__ = fn(n) super().__init__(n); @tag = "t" end
end
let w = W::("cy")
[w.n, w.greet(), w.tag]
`,
                { Widget },
            ),
        ).toEqual(["cy", "hi cy", "t"]);
        // Error as a base constructs like Error.
        expect(
            await evalOop(
                vm,
                `
let MyErr = class(Error) end
let e = MyErr::("boom")
[e.message, isinstance(e, Error)]
`,
                { Error },
            ),
        ).toEqual(["boom", true]);
    });

    test("second JS base: isinstance yes, host instanceof no", async () => {
        class J1 {
            a() {
                return "a";
            }
        }
        class J2 {
            b() {
                return "b";
            }
        }
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let D = class(J1, J2) end
let d = D::()
[d.a(), d.b(), isinstance(d, J1), isinstance(d, J2)]
`,
                { J1, J2 },
            ),
        ).toEqual(["a", "b", true, true]);
        const D: any = await evalOop(vm, "let D = class(J1, J2) end\nD", {
            J1,
            J2,
        });
        const d = new D();
        expect(d instanceof J1).toBeTrue();
        // A plain JS base cannot be given a Symbol.hasInstance, and
        // the prototype chain follows only the first parent.
        expect(d instanceof J2).toBeFalse();
    });

    test("bare @ is this", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let Counter = class
    let __init__ = fn() @n = 0 end
    let inc = fn() @n += 1; @ end
    let me = fn() @ end
    let pair = fn() [@, @n] end
    let callInc = fn() @.inc(); @n end
    let casc = fn() @..inc()..inc(); @n end
    let make = classmethod(fn() @::() end)
    let viaClass = fn() @.__class__::() end
end
let c = Counter::()
[c.inc() == c, c.me() == c, c.pair() == [c, 1], c.callInc(), c.casc(),
 c.make().__class__ == Counter, c.viaClass().__class__ == Counter]
`,
            ),
        ).toEqual([true, true, true, 2, 4, true, true]);
        expect(
            await evalOop(vm, "let o = [x: 5, get: fn() @ end]; o.get() == o"),
        ).toBeTrue();
        await expect(evalOop(vm, "(fn() @ end)()")).rejects.toThrow(
            "backolon.eval.no_this",
        );
        // Infix @ is still matmul.
        expect(
            await evalOop(
                vm,
                `
let Vec = class
    let __init__ = fn(x) @x = x end
    let __matmul__ = fn(other) @x * other.x end
end
Vec::(3) @ Vec::(4)
`,
            ),
        ).toBe(12);
    });

    test("property: own property shadows, deleter, class access", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let Box = class
    let __init__ = fn() @_v = 1 end
    let v = property(fn() @_v end, fn(x) @_v = x end, fn() @_v = 99 end)
end
let b = Box::()
let seen = [b.v]
b.v = 5
seen += [b.v]
del b.v
seen + [b.v, Box.v.fget != ()]
`,
            ),
        ).toEqual([1, 5, 99, true]);
        const Box: any = await evalOop(
            vm,
            `
let Box = class
    let __init__ = fn() @_v = 1 end
    let v = property(fn() @_v end, fn(x) @_v = x * 10 end)
end
Box
`,
        );
        const b = new Box();
        expect(b.v).toBe(1);
        b.v = 3;
        expect(b.v).toBe(30);
        Object.defineProperty(b, "v", {
            value: 777,
            writable: true,
            configurable: true,
            enumerable: true,
        });
        expect(b.v).toBe(777);
        expect(await evalOop(vm, "b.v", { b })).toBe(777);
    });

    test("classmethod binds the subclass, staticmethod is shared and unbound", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let A = class
    let label = classmethod(fn() @.__name__ end)
    let make = classmethod(fn() @::() end)
    let twice = staticmethod(fn(x) x * 2 end)
end
let B = class(A) end
let label = B.label
[A.label(), B.label(), B::().label(), label(),
 B.make().__class__ == B, B.twice(4), B::().twice(5),
 A.twice == B.twice, A.twice == B::().twice]
`,
            ),
        ).toEqual(["A", "B", "B", "B", true, 8, 10, true, true]);
    });

    test("staticmethod has no this", async () => {
        const vm = makeVMWithBuiltins();
        await expect(
            evalOop(
                vm,
                "let A = class let stat = staticmethod(fn() @ end) end\nA.stat()",
            ),
        ).rejects.toThrow("backolon.eval.no_this");
    });

    test("__new__ creates, __init__ initializes", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let Token = class
    let __new__ = fn(x) let o = super().__new__(); o.x = x * 2; o end
    let __init__ = fn(x) @y = x + 1 end
end
let t = Token::(10)
[t.x, t.y, isinstance(t, Token)]
`,
            ),
        ).toEqual([20, 11, true]);
        await expect(
            evalOop(
                vm,
                "let Bad = class let __new__ = fn() 5 end end\nBad::()",
            ),
        ).rejects.toThrow();
    });

    test("bound methods keep signature and identity", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let A = class let m = fn(x, y = 10) x + y end end
let a = A::()
let m = a.m
[m(1), m(1, y: 2), m(x: 3), a.m == a.m]
`,
            ),
        ).toEqual([11, 3, 13, true]);
    });

    test("super(cls, obj) and super assignment", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let A = class
    let __init__ = fn() @_v = 0 end
    let v = property(fn() @_v end, fn(x) @_v = x + 100 end)
    let who = fn() "A" end
end
let B = class(A)
    let who = fn() "B" end
    let setv = fn(x) super().v = x end
end
let b = B::()
b.setv(1)
[super(B, b).who(), b.v]
`,
            ),
        ).toEqual(["A", 101]);
    });

    test("property and classmethod", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let Counter = class
    let __init__ = fn() @_n = 0 end
    let n = property(fn() @_n end, fn(v) @_n = v * 2 end)
    let label = classmethod(fn() @.__name__ end)
end
let c = Counter::()
c.n = 21
[c.n, Counter.label(), c.label()]
`,
            ),
        ).toEqual([42, "Counter", "Counter"]);
    });

    test("property setter decorator form and __getattr__", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let Box = class
    let __init__ = fn() @_v = 1 end
    let v = property(fn() @_v end)
    v = v.setter(fn(x) @_v = x + 1 end)
    let __getattr__ = fn(name) "missing:" + name end
end
let b = Box::()
b.v = 10
[b.v, b.whatever]
`,
            ),
        ).toEqual([11, "missing:whatever"]);
    });

    test("property is a duck-typed Ref, live-patchable through the class", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let Foo = class() let x = property(fn() "first" end) end
let bar = Foo::()
let seen = [bar.x]
Foo.x = Foo.x.getter(fn() "second" end)
seen + [bar.x, Foo.x == Foo.x, bar.("x")]
`,
            ),
        ).toEqual(["first", "second", true, "second"]);
    });

    test("property setter and deleter delegate, subclass overrides", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let Box = class
    let __init__ = fn() @_v = 1 end
    let v = property(fn() @_v end, fn(x) @_v = x * 2 end, fn() @_v = 0 end)
end
let Sub = class(Box) let v = property(fn() "sub" end) end
let b = Box::()
b.v = 10
let seen = [b.v]
b.v += 1
seen += [b.v]
del b.v
seen += [b.v, Sub::().v]
Sub.v = Sub.v.getter(fn() "patched" end)
seen + [Sub::().v, b.v]
`,
            ),
        ).toEqual([20, 42, 0, "sub", "patched", 0]);
        // A get-only property is not writable: assignment delegates
        // to its __set__ and fails there, instead of shadowing it.
        await expect(
            evalOop(
                vm,
                "let A = class let x = property(fn() 1 end) end\nlet a = A::()\na.x = 2",
            ),
        ).rejects.toThrow("backolon.class.no_setter");
        await expect(
            evalOop(
                vm,
                "let A = class let x = property(fn() 1 end) end\nlet a = A::()\ndel a.x",
            ),
        ).rejects.toThrow("backolon.class.no_deleter");
    });

    test("any duck-typed Ref as a class attribute auto-unwraps", async () => {
        const vm = makeVMWithBuiltins();
        // No property() involved: a plain object with __get__/__set__/
        // __del__ is a Ref. It runs bound to the receiver (@bonus is
        // the instance's), with its own state in the closure, shared
        // by every instance the class attribute serves.
        expect(
            await evalOop(
                vm,
                `
let makeRef = fn()
    let stored = 0
    [__get__: fn() stored + @bonus end,
     __set__: fn(v) stored = v end,
     __del__: fn() stored = -1 end]
end
let Foo = class
    let __init__ = fn(bonus) @bonus = bonus end
    let x = makeRef()
end
let bar = Foo::(100)
let baz = Foo::(1)
let seen = [bar.x, baz.x]
bar.x = 5
seen += [bar.x, baz.x]
del bar.x
seen += [bar.x]
let r = &bar.x
seen += [(*r)];
(*r) = 7
seen + [bar.x, Foo.x == Foo.x]
`,
            ),
        ).toEqual([100, 1, 105, 6, 99, 99, 107, true]);
        // The same mechanism on a plain object attribute.
        expect(
            await evalOop(
                vm,
                `
let stored = 0
let o = [bonus: 10,
         x: [__get__: fn() stored + @bonus end,
             __set__: fn(v) stored = v end,
             __del__: fn() stored = -1 end]]
let seen = [o.x]
o.x = 5
seen += [o.x]
del o.x
seen + [o.x, o.("x").__get__ != ()]
`,
            ),
        ).toEqual([10, 15, 9, true]);
    });

    test("a property returning a function is callable in place", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let Foo = class
    let __init__ = fn() @bonus = 3 end
    let f = property(fn() fn() @bonus end end)
    let deep = property(fn() [y: @bonus] end)
end
let bar = Foo::()
[bar.f(), bar.deep.y]
`,
            ),
        ).toEqual([3, 3]);
    });

    test("anonymous class, no-init args error, bad base", async () => {
        const vm = makeVMWithBuiltins();
        expect(await evalOop(vm, "let C = class let x = 7 end\nC::().x")).toBe(
            7,
        );
        await expect(
            evalOop(vm, "let E = class let x = 1 end\nE::(2)"),
        ).rejects.toThrow();
        await expect(
            evalOop(vm, "let F = class(5) let x = 1 end"),
        ).rejects.toThrow();
        await expect(evalOop(vm, "issubclass(5, 6)")).rejects.toThrow();
    });

    test("export let class", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(vm, "export let G = class let x = 3 end\nG::().x"),
        ).toBe(3);
    });

    test("class syntax comes from core:oop, not the builtin grammar", async () => {
        expect((backolonGrammar as any).class).toBeUndefined();
        expect((backolonGrammar as any).class_bases).toBeUndefined();
        const vm = makeVMWithBuiltins();
        // Importing alone gives the members but does not install the syntax:
        // class is still just a (nonexistent) name there.
        const url = new URL("test:///import-only.bk");
        const mod = vm.createAndCacheModule(url, null);
        await expect(
            vm.evalText(
                mod,
                url,
                'let oop = import "core:oop"\nlet C = class let x = 1 end',
            ),
        ).rejects.toThrow();
        expect(await evalOop(vm, "let C = class let x = 1 end\nC::().x")).toBe(
            1,
        );
    });

    test("name is inferred from assignment, like a Lambda", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let Named = class end
let anon = (class end).__name__
let reassigned
reassigned = class end
[Named.__name__, Named.name, anon, reassigned.__name__]
`,
            ),
        ).toEqual(["Named", "Named", "<anonymous>", "reassigned"]);
    });

    test("@name needs no space, @.name allows it, bare @ before end", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let C = class
    let __init__ = fn() @x = 1 end
    let getEnd = fn() @end end
    let getEndDot = fn() @. end end
    let getEndDot2 = fn() @ .end end
    let me = fn() @ end
    let getX = fn() @x end
end
C.end = "endmember"
let c = C::()
[c.getEnd(), c.getEndDot(), c.getEndDot2(), c.me() == c, c.getX()]
`,
            ),
        ).toEqual(["endmember", "endmember", "endmember", true, 1]);
    });

    test("cyclic bases terminate the DFS", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let A = class let m = fn() 1 end end
let B = class(A) end
A.__bases__ = [B]
[B::().m(), issubclass(B, A), issubclass(A, B)]
`,
            ),
        ).toEqual([1, true, true]);
    });

    test("^name is super().name: call, property, assignment, bare ^", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let A = class
    let __init__ = fn() @_v = 1 end
    let v = property(fn() @_v end, fn(x) @_v = x + 100 end)
    let who = fn() "A" end
    let greet = fn() "hi from " + @who() end
end
let B = class(A)
    let who = fn() "B>" + ^who() end
    let greet = fn() ^greet() + "!" end
    let readV = fn() ^v end
    let writeV = fn(x) ^v = x end
    let readVDot = fn() ^. v end
    let readVKey = fn(k) ^(k) end
    let proxyWho = fn() ^.who() end
end
let b = B::()
let before = [b.who(), b.greet(), b.readV(), b.readVDot(), b.readVKey("v"), b.proxyWho()]
b.writeV(1)
[before, b.v]
`,
            ),
        ).toEqual([["B>A", "hi from B>A!", 1, 1, 1, "A"], 101]);
    });

    test("^name needs no space, ^.name allows it, infix ^ is still xor", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let A = class let m = fn() 5 end end
let B = class(A)
    let viaDot = fn() ^ .m() end
    let xor = fn() 6 ^ 3 end
end
let b = B::()
[b.viaDot(), b.xor()]
`,
            ),
        ).toEqual([5, 5]);
    });

    test("^name in a parameter list is still a block parameter", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let f = fn(^blk) blk() end
let g = fn(...^bs) bs.(0)() + bs.(1)() end
[f(40 + 2), g(1 + 1, 2 + 2)]
`,
            ),
        ).toEqual([42, 6]);
    });

    test("^name outside a class is a clear error", async () => {
        const vm = makeVMWithBuiltins();
        // No super in scope at all (core:oop not even used for its syntax
        // here beyond the prelude's destructuring, which binds the explicit
        // super -- so use a fresh module without it via a nested fn in a
        // scope where super is shadowed away is not possible; instead check
        // the explicit-super error and the no-super error separately).
        await expect(evalOop(vm, "^foo")).rejects.toThrow(
            "backolon.class.bad_super",
        );
        const vm2 = makeVMWithBuiltins();
        const url = new URL("test:///no-super.bk");
        const mod = vm2.createAndCacheModule(url, null);
        await expect(vm2.evalText(mod, url, "^foo")).rejects.toThrow(
            "backolon.eval.no_super",
        );
    });
    test("calling a class without ::() is a TypeError, not a panic", async () => {
        const vm = makeVMWithBuiltins();
        await expect(
            evalOop(vm, "let Point = class end\nPoint()"),
        ).rejects.toThrow("backolon.class.not_callable");
        expect(
            await evalOop(
                vm,
                "let Point = class end\ntry Point() catch e = TypeError do 42 end end",
            ),
        ).toBe(42);
    });
});

describe("destructuring into this/super and parameter patterns", () => {
    test("let [@x, @y] and let [`@x:, `@y:] inside a method", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let P = class
    let fromList = fn() let [@x, @y] = [3, 4]; [@x, @y] end
    let fromMap = fn() let [\`@x:, \`@y:] = [x: 5, y: 6]; [@x, @y] end
end
let p = P::()
[p.fromList(), p.fromMap()]
`,
            ),
        ).toEqual([
            [3, 4],
            [5, 6],
        ]);
    });

    test("^x target in a pattern assigns through super", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let A = class let v = 1 end
let B = class(A)
    let m = fn() let [^v, @w] = [9, 10]; [@v, @w] end
end
B::().m()
`,
            ),
        ).toEqual([9, 10]);
    });

    test("constructor parameter properties fn(@x, @y)", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let x = 99
let Point = class
    let __init__ = fn(@x, @y = 10) end
    let outerX = fn() x end
end
let p = Point::(3, 4)
let q = Point::(3)
[p.x, p.y, q.x, q.y, p.outerX()]
`,
            ),
        ).toEqual([3, 4, 3, 10, 99]);
    });

    test("@x parameter with options and keyword name", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let P = class
    let m = fn(@x: [\`small: 1, \`big: 100] = 0) @x end
end
let p = P::()
[p.m(.small), p.m(.big), p.m(), p.m(x: 7)]
`,
            ),
        ).toEqual([1, 100, 0, 7]);
    });

    test("pattern parameters, nested, with defaults and options", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let f = fn([[a], [k: b], [\`c:]]) a + b + c end
let g = fn([a, b] = [1, 2]) a + b end
let h = fn([a, b]: [\`pair: [1, 2], \`other: [3, 4]] = [0, 0]) a + b end
[f([[1], [k: 2], [c: 3]]), g(), g([5, 6]), h(.pair), h(.other), h(), h(.pair |*> it + 1)]
`,
            ),
        ).toEqual([6, 3, 11, 3, 7, 0, 5]);
    });

    test("member and shorthand targets inside a parameter pattern", async () => {
        const vm = makeVMWithBuiltins();
        expect(
            await evalOop(
                vm,
                `
let foo = [bar: 0, baz: 0]
let P = class
    let m = fn([[foo.bar], [\`foo.baz:], [\`@x:]]) [@x, foo.bar, foo.baz] end
end
P::().m([[7], [baz: 8], [x: 9]])
`,
            ),
        ).toEqual([9, 7, 8]);
    });

    test("flags on a destructuring parameter are a clear error", async () => {
        for (const src of [
            "let f = fn(`[a, b]) a end",
            "let f = fn(&[a, b]) a end",
            "let f = fn(^[a, b]) a end",
            "let f = fn(...[a, b]) a end",
            "let f = fn(...:[a]) a end",
            "let f = fn([`a, b]) a end",
            "let f = fn([...a, b]) b end",
            "let f = fn(@) 1 end",
        ]) {
            const vm = makeVMWithBuiltins();
            await expect(evalOop(vm, src)).rejects.toThrow(
                "backolon.call.bad_parameter",
            );
        }
    });
});

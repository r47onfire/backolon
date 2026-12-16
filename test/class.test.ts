import { describe, expect, test } from "bun:test";
import { evalIn, makeVMWithBuiltins } from "./utils";

describe("class", () => {
    test("define, construct, methods, class attributes", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `
class Point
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

    test("inheritance, super(), bound methods", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `
class Point
  let __init__ = fn(x, y) @x = x; @y = y end
  let norm2 = fn() @x * @x + @y * @y end
end
class Point3(Point)
  let __init__ = fn(x, y, z) super().__init__(x, y); @z = z end
  let norm2 = fn() super().norm2() + @z * @z end
end
let p = Point3::(3, 4, 12)
let m = p.norm2
[m(), issubclass(Point3, Point), issubclass(Point, Point3),
 isinstance(p, Point), isinstance(p, [Point3]), isinstance(5, Point)]
`,
            ),
        ).toEqual([169, true, false, true, true, false]);
    });

    test("diamond search is dumb DFS, first parent first", () => {
        const vm = makeVMWithBuiltins();
        // Search order for D(B, C) with B(A) and C(A) is D, B, A, C:
        // B's whole subtree (including A) is searched before C, so
        // super() from B continues at A and C.who never runs, and an
        // attribute defined in both A and C resolves to A's.
        expect(
            evalIn(
                vm,
                `
class A
  let who = fn() "A" end
  let x = "A"
end
class B(A) let who = fn() "B>" + super().who() end end
class C(A)
  let who = fn() "C>" + super().who() end
  let x = "C"
  let cOnly = fn() "c" end
end
class D(B, C) let who = fn() "D>" + super().who() end end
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

    test("multiple inheritance resolves first parent first", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `
class B let m = fn() "B" end end
class C let m = fn() "C" end end
class D(B, C) end
class E(C, B) end
[D::().m(), E::().m()]
`,
            ),
        ).toEqual(["B", "C"]);
    });

    test("patching a parent class affects existing subclass instances", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `
class A let m = fn() 1 end end
class B(A) end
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
        expect(() =>
            evalIn(
                vm,
                "class A let m = fn() 1 end end\nclass B(A) end\nlet b = B::()\ndel A.m\nb.m()",
            ),
        ).toThrow();
    });

    test("a class is a JS constructor: host new and instanceof", () => {
        const vm = makeVMWithBuiltins();
        const Point: any = evalIn(
            vm,
            `
class Point
  let __init__ = fn(x, y) @x = x; @y = y end
  let norm2 = fn() @x * @x + @y * @y end
end
class Point3(Point)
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
        expect(p instanceof PointClass).toBe(true);
        expect(Object.getPrototypeOf(p)).toBe(PointClass.prototype);
        expect(p.__class__).toBe(PointClass);
        expect(p.constructor).toBe(PointClass);
        // Extracted methods stay bound, host-side too.
        const m = p.norm2;
        expect(m()).toBe(25);
        const p3 = new Point3Class(3, 4, 12);
        expect(p3 instanceof Point3Class).toBe(true);
        expect(p3 instanceof PointClass).toBe(true);
        expect(p instanceof Point3Class).toBe(false);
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
        expect(p4 instanceof Point4).toBe(true);
        expect(p4 instanceof PointClass).toBe(true);
        expect(p instanceof Point4).toBe(false);
        // Calling a class without constructing is an error.
        expect(() => PointClass(3, 4)).toThrow();
        expect(evalIn(vm, "callable(Point)", { Point: PointClass })).toBe(true);
    });

    test("host instanceof works for every Backolon base", () => {
        const vm = makeVMWithBuiltins();
        const [A, B, C, D]: any[] = evalIn(
            vm,
            `
class A end
class B(A) end
class C(A) end
class D(B, C) end
[A, B, C, D]
`,
        );
        const d = new D();
        expect(d instanceof D).toBe(true);
        expect(d instanceof B).toBe(true);
        // C is not on the first-parent prototype chain; Symbol.hasInstance
        // on the Backolon base answers for the full DFS anyway.
        expect(d instanceof C).toBe(true);
        expect(d instanceof A).toBe(true);
        expect(new B() instanceof C).toBe(false);
    });

    test("plain JS bases", () => {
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
            evalIn(
                vm,
                `
class W(Widget) end
let w = W::("bob")
[w.n, w.greet(), w.secret(), isinstance(w, Widget),
 issubclass(W, Widget), W.make()]
`,
                { Widget },
            ),
        ).toEqual(["bob", "hi bob", 42, true, true, "made"]);
        const W: any = evalIn(vm, "class W(Widget) end\nW", { Widget });
        const w = new W("ann");
        expect(w.greet()).toBe("hi ann");
        expect(w instanceof W).toBe(true);
        expect(w instanceof Widget).toBe(true);
        // With __init__, super().__init__ constructs the JS base and
        // copies its own properties onto the instance.
        expect(
            evalIn(
                vm,
                `
class W(Widget)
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
            evalIn(
                vm,
                `
class MyErr(Error) end
let e = MyErr::("boom")
[e.message, isinstance(e, Error)]
`,
                { Error },
            ),
        ).toEqual(["boom", true]);
    });

    test("second JS base: isinstance yes, host instanceof no", () => {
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
            evalIn(
                vm,
                `
class D(J1, J2) end
let d = D::()
[d.a(), d.b(), isinstance(d, J1), isinstance(d, J2)]
`,
                { J1, J2 },
            ),
        ).toEqual(["a", "b", true, true]);
        const D: any = evalIn(vm, "class D(J1, J2) end\nD", { J1, J2 });
        const d = new D();
        expect(d instanceof J1).toBe(true);
        // A plain JS base cannot be given a Symbol.hasInstance, and
        // the prototype chain follows only the first parent.
        expect(d instanceof J2).toBe(false);
    });

    test("bare @ is this", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `
class Counter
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
            evalIn(vm, "let o = [x: 5, get: fn() @ end]; o.get() == o"),
        ).toBe(true);
        expect(() => evalIn(vm, "(fn() @ end)()")).toThrow(
            "backolon.eval.no_this",
        );
        // Infix @ is still matmul.
        expect(
            evalIn(
                vm,
                `
class Vec
  let __init__ = fn(x) @x = x end
  let __matmul__ = fn(other) @x * other.x end
end
Vec::(3) @ Vec::(4)
`,
            ),
        ).toBe(12);
    });

    test("property: own property shadows, deleter, class access", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `
class Box
  let __init__ = fn() @_v = 1 end
  let v = property(fn() @_v end, fn(x) @_v = x end, fn() @_v = 99 end)
end
let b = Box::()
let seen = [b.v]
b.v = 5
seen = seen + [b.v]
del b.v
seen + [b.v, Box.v.__get__(b)]
`,
            ),
        ).toEqual([1, 5, 99, 99]);
        const Box: any = evalIn(
            vm,
            `
class Box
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
        expect(evalIn(vm, "b.v", { b })).toBe(777);
    });

    test("classmethod binds the subclass, staticmethod binds nothing", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `
class A
  let label = classmethod(fn() @.__name__ end)
  let make = classmethod(fn() @::() end)
  let twice = staticmethod(fn(x) x * 2 end)
end
class B(A) end
let label = B.label
[A.label(), B.label(), B::().label(), label(),
 B.make().__class__ == B, B.twice(4), B::().twice(5)]
`,
            ),
        ).toEqual(["A", "B", "B", "B", true, 8, 10]);
        expect(() =>
            evalIn(
                vm,
                "class A let stat = staticmethod(fn() @ end) end\nA.stat()",
            ),
        ).toThrow("backolon.eval.no_this");
    });

    test("__new__ creates, __init__ initializes", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `
class Token
  let __new__ = fn(x) let o = super().__new__(); o.x = x * 2; o end
  let __init__ = fn(x) @y = x + 1 end
end
let t = Token::(10)
[t.x, t.y, isinstance(t, Token)]
`,
            ),
        ).toEqual([20, 11, true]);
        expect(() =>
            evalIn(vm, "class Bad let __new__ = fn() 5 end end\nBad::()"),
        ).toThrow();
    });

    test("bound methods keep signature and identity", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `
class A let m = fn(x, y = 10) x + y end end
let a = A::()
let m = a.m
[m(1), m(1, y: 2), m(x: 3), a.m == a.m]
`,
            ),
        ).toEqual([11, 3, 13, true]);
    });

    test("super(cls, obj) and super assignment", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `
class A
  let __init__ = fn() @_v = 0 end
  let v = property(fn() @_v end, fn(x) @_v = x + 100 end)
  let who = fn() "A" end
end
class B(A)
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

    test("property, classmethod, staticmethod", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `
class Counter
  let __init__ = fn() @_n = 0 end
  let n = property(fn() @_n end, fn(v) @_n = v * 2 end)
  let label = classmethod(fn() @.__name__ end)
  let twice = staticmethod(fn(x) x * 2 end)
end
let c = Counter::()
c.n = 21
[c.n, Counter.twice(4), c.twice(5), Counter.label(), c.label()]
`,
            ),
        ).toEqual([42, 8, 10, "Counter", "Counter"]);
    });

    test("property setter decorator form and __getattr__", () => {
        const vm = makeVMWithBuiltins();
        expect(
            evalIn(
                vm,
                `
class Box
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

    test("anonymous class, no-init args error, bad base", () => {
        const vm = makeVMWithBuiltins();
        expect(evalIn(vm, "let C = class let x = 7 end\nC::().x")).toBe(7);
        expect(() => evalIn(vm, "class E let x = 1 end\nE::(2)")).toThrow();
        expect(() => evalIn(vm, "class F(5) let x = 1 end")).toThrow();
        expect(() => evalIn(vm, "issubclass(5, 6)")).toThrow();
    });

    test("export class", () => {
        const vm = makeVMWithBuiltins();
        expect(evalIn(vm, "export class G let x = 3 end\nG::().x")).toBe(3);
    });
});


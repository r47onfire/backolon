import { describe, expect, test } from "bun:test";
import { createMathModule } from "../src/runtime/stdlib/core/math";
import { createRandomModule } from "../src/runtime/stdlib/core/random";
import { makeVMWithBuiltins } from "./utils";

// core:math and core:random are not registered in the VM yet, so these tests
// create the modules directly and call their bindings through vm.call.
const setup = () => {
    const vm = makeVMWithBuiltins();
    const math = createMathModule(vm);
    const random = createRandomModule(vm);
    const call = (mod: typeof math, name: string, ...args: any[]) =>
        vm.call(mod.get(name), undefined, args, mod);
    return { vm, math, random, call };
};

describe("core:math", () => {
    test("constants", () => {
        const { math } = setup();
        expect(math.id.href).toBe("core:math");
        expect(math.get("pi")).toBe(Math.PI);
        expect(math.get("tau")).toBe(2 * Math.PI);
        expect(math.get("e")).toBe(Math.E);
        expect(math.get("ln2")).toBe(Math.LN2);
        expect(math.get("ln10")).toBe(Math.LN10);
        expect(math.get("log2e")).toBe(Math.LOG2E);
        expect(math.get("log10e")).toBe(Math.LOG10E);
        expect(math.get("sqrt1_2")).toBe(Math.SQRT1_2);
        expect(math.get("sqrt2")).toBe(Math.SQRT2);
        expect(math.get("inf")).toBe(Infinity);
        expect(math.get("nan")).toBeNaN();
        for (const name of ["pi", "tau", "sqrt", "atan2", "is_nan"])
            expect(math.isExported(name)).toBeTrue();
        expect(math.docs.get("pi")).toContain(".value {number}");
    });

    test("unary, binary, and variadic functions", () => {
        const { math, call } = setup();
        expect(call(math, "sqrt", 16)).toBe(4);
        expect(call(math, "sqrt", -1)).toBeNaN();
        expect(call(math, "floor", -1.5)).toBe(-2);
        expect(call(math, "ceil", -1.5)).toBe(-1);
        expect(call(math, "trunc", -1.5)).toBe(-1);
        expect(call(math, "round", 2.5)).toBe(3);
        expect(call(math, "abs", -3)).toBe(3);
        expect(call(math, "sign", -3)).toBe(-1);
        expect(call(math, "log", Math.E)).toBeCloseTo(1);
        expect(call(math, "atan2", 1, 0)).toBeCloseTo(Math.PI / 2);
        expect(call(math, "pow", 2, 10)).toBe(1024);
        expect(call(math, "imul", 0xffffffff, 5)).toBe(-5);
        expect(call(math, "max", 1, 9, 3)).toBe(9);
        expect(call(math, "min", 1, 9, 3)).toBe(1);
        expect(call(math, "max")).toBe(-Infinity);
        expect(call(math, "min")).toBe(Infinity);
        expect(call(math, "hypot", 3, 4)).toBe(5);
        expect(call(math, "hypot")).toBe(0);
        expect(call(math, "is_nan", NaN)).toBeTrue();
        expect(call(math, "is_nan", 1)).toBeFalse();
        expect(call(math, "is_inf", -Infinity)).toBeTrue();
        expect(call(math, "is_finite", Infinity)).toBeFalse();
        expect(call(math, "is_finite", 1)).toBeTrue();
        // bigints convert to doubles
        expect(call(math, "floor", 10n)).toBe(10);
        expect(math.get("sqrt").__doc__).toContain(".func sqrt(x)");
    });

    test("non-numbers are a TypeError, not coerced", () => {
        const { math, call } = setup();
        expect(() => call(math, "sqrt", "16")).toThrow(
            "backolon.operator.unary.wrong_type",
        );
        expect(() => call(math, "sqrt", null)).toThrow(
            "backolon.operator.unary.wrong_type",
        );
        expect(() => call(math, "pow", 2, "10")).toThrow(
            "backolon.operator.unary.wrong_type",
        );
        expect(() => call(math, "max", 1, "9")).toThrow(
            "backolon.operator.unary.wrong_type",
        );
    });
});

describe("core:random", () => {
    test("seed makes the sequence reproducible", () => {
        const { random, call } = setup();
        const sequence = () => {
            call(random, "seed", 42);
            return Array.from({ length: 5 }, () => call(random, "random"));
        };
        const first = sequence();
        expect(sequence()).toEqual(first);
        for (const value of first) {
            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThan(1);
        }
        call(random, "seed", "hello");
        const fromString = Array.from({ length: 5 }, () =>
            call(random, "random"),
        );
        call(random, "seed", "hello");
        expect(Array.from({ length: 5 }, () => call(random, "random"))).toEqual(
            fromString,
        );
        // reseeding with no value works and stays in range
        call(random, "seed");
        const value = call(random, "random");
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThan(1);
        expect(() => call(random, "seed", [])).toThrow(
            "backolon.operator.unary.wrong_type",
        );
        expect(random.get("random").__doc__).toContain(".func random()");
    });

    test("uniform, randint, and randrange stay in range", () => {
        const { random, call } = setup();
        call(random, "seed", 7);
        for (let i = 0; i < 200; i++) {
            const u = call(random, "uniform", 2, 3);
            expect(u).toBeGreaterThanOrEqual(2);
            expect(u).toBeLessThan(3);
        }
        const seen = new Set<number>();
        for (let i = 0; i < 300; i++) {
            const n = call(random, "randint", 1, 3);
            expect(Number.isInteger(n)).toBeTrue();
            seen.add(n);
        }
        // both ends are inclusive
        expect([...seen].sort()).toEqual([1, 2, 3]);
        expect(call(random, "randint", 5, 5)).toBe(5);
        expect(() => call(random, "randint", 3, 1)).toThrow(
            "backolon.eval.index_out_of_range",
        );
        expect(() => call(random, "randint", 1.5, 3)).toThrow(
            "backolon.operator.unary.wrong_type",
        );

        for (let i = 0; i < 100; i++) {
            expect(call(random, "randrange", 5)).toBeLessThan(5);
            const between = call(random, "randrange", 2, 5);
            expect(between).toBeGreaterThanOrEqual(2);
            expect(between).toBeLessThan(5);
            expect([10, 7, 4, 1]).toContain(
                call(random, "randrange", 10, 0, -3),
            );
            expect(call(random, "randrange", 0, 10, 3) % 3).toBe(0);
        }
        expect(() => call(random, "randrange", 0)).toThrow(
            "backolon.eval.index_out_of_range",
        );
        expect(() => call(random, "randrange", 0, 10, 0)).toThrow(
            "backolon.operator.unary.wrong_type",
        );
    });

    test("choice, shuffle, and sample", () => {
        const { random, call } = setup();
        call(random, "seed", 99);
        for (let i = 0; i < 50; i++)
            expect(["a", "b", "c"]).toContain(
                call(random, "choice", ["a", "b", "c"]),
            );
        expect("abc").toContain(call(random, "choice", "abc"));
        expect(() => call(random, "choice", [])).toThrow(
            "backolon.eval.index_out_of_range",
        );
        expect(() => call(random, "choice", 3)).toThrow(
            "backolon.operator.unary.wrong_type",
        );

        const list = [1, 2, 3, 4, 5, 6, 7, 8];
        const shuffled = call(random, "shuffle", list);
        expect(shuffled).toBe(list);
        expect([...list].sort((a, b) => a - b)).toEqual([
            1, 2, 3, 4, 5, 6, 7, 8,
        ]);
        expect(() => call(random, "shuffle", "abc")).toThrow(
            "backolon.operator.unary.wrong_type",
        );

        const population = [1, 2, 3, 4, 5];
        const picked = call(random, "sample", population, 3);
        expect(picked).toHaveLength(3);
        expect(new Set(picked).size).toBe(3);
        for (const item of picked) expect(population).toContain(item);
        expect(population).toEqual([1, 2, 3, 4, 5]);
        const all = call(random, "sample", population, 5);
        expect(all).not.toBe(population);
        expect([...all].sort()).toEqual(population);
        expect(call(random, "sample", population, 0)).toEqual([]);
        expect(call(random, "sample", "abc", 2)).toHaveLength(2);
        expect(() => call(random, "sample", population, 6)).toThrow(
            "backolon.eval.index_out_of_range",
        );
    });

    test("chance and weighted_choice", () => {
        const { random, call } = setup();
        call(random, "seed", 1234);
        expect(call(random, "chance", 1)).toBeTrue();
        expect(call(random, "chance", 2)).toBeTrue();
        expect(call(random, "chance", -0.5)).toBeFalse();
        let trues = 0;
        for (let i = 0; i < 1000; i++) if (call(random, "chance", 0.5)) trues++;
        expect(trues).toBeGreaterThan(400);
        expect(trues).toBeLessThan(600);

        const pairs = [
            ["a", 0],
            ["b", 1],
            ["c", 0],
        ];
        for (let i = 0; i < 20; i++)
            expect(call(random, "weighted_choice", pairs)).toBe("b");
        expect(
            call(
                random,
                "weighted_choice",
                new Map([
                    ["a", 0],
                    ["b", 2],
                ]),
            ),
        ).toBe("b");
        expect(call(random, "weighted_choice", { a: 0, b: 2 })).toBe("b");
        expect(() => call(random, "weighted_choice", [["a", 0]])).toThrow(
            "backolon.eval.index_out_of_range",
        );
        expect(() => call(random, "weighted_choice", [["a", -1]])).toThrow(
            "backolon.operator.unary.wrong_type",
        );
        expect(() => call(random, "weighted_choice", [])).toThrow(
            "backolon.eval.index_out_of_range",
        );
    });

    test("sources are wrapped into [0, 1) and can be installed", () => {
        const { random, call } = setup();
        for (const [name, args] of [
            ["alea", ["seed"]],
            ["alea", []],
            ["lcg", [42]],
            ["lcg", [-42]],
            ["xorshift32", [42]],
            ["xorshift32", [-42]],
            ["xorshift32", [0]],
        ] as const) {
            const source = call(random, name, ...args);
            expect(typeof source).toBe("function");
            for (let i = 0; i < 500; i++) {
                const value = source();
                expect(value).toBeGreaterThanOrEqual(0);
                expect(value).toBeLessThan(1);
            }
        }
        // same seed, same sequence, for each source kind
        for (const name of ["alea", "lcg", "xorshift32"]) {
            const a = call(random, name, name === "alea" ? "x" : 123);
            const b = call(random, name, name === "alea" ? "x" : 123);
            expect(Array.from({ length: 5 }, () => a())).toEqual(
                Array.from({ length: 5 }, () => b()),
            );
        }

        call(random, "set_source", call(random, "lcg", 42));
        const installed = Array.from({ length: 5 }, () =>
            call(random, "random"),
        );
        const direct = call(random, "lcg", 42);
        expect(installed).toEqual(Array.from({ length: 5 }, () => direct()));
        expect(call(random, "get_source")).toBeFunction();

        // a plain host function is wrapped into range too
        call(random, "set_source", () => 1.25);
        expect(call(random, "random")).toBe(0.25);
        expect(() => call(random, "set_source", 42)).toThrow(
            "backolon.operator.unary.wrong_type",
        );
        // seed() discards an installed source
        call(random, "seed", 42);
        expect(call(random, "random")).not.toBe(0.25);
    });
});

import { describe, expect, test } from "bun:test";
import {
    BTypeError,
    Builtin,
    compare,
    ComparisonOp,
    Context,
    Env,
    NotImplemented,
    ONE_ARG_SIG,
    runBinaryMethod,
    Task,
    ValueError,
} from "../src";
import { drive, makeBareVM, makeVMWithBuiltins } from "./utils";

const vm = makeBareVM();
const task = new Task(vm, "test", 0);
const env = new Env();
const ctx = new Context(task, env, null, null);

/** Run a binary operation the way the language does: left <op> right. */
const v = (op: string, left: any, right: any): any =>
    drive(runBinaryMethod(ctx, op, left, right));

/** Run a unary dunder: unary operations have no reflected form to try. */
const u = (dunder: any, thisArg: any): any =>
    drive(dunder.run(ctx, thisArg, []));

/** Run a comparison the way the language does: left <op> right. */
const cmp = (left: any, right: any, op: ComparisonOp): any =>
    drive(compare(ctx, left, right, op));

describe("Number", () => {
    test("add, including the bigint mixing rules", () => {
        expect(v("add", 5, 3)).toBe(8);
        expect(v("add", 5, 3n)).toBe(8n);
        expect(v("add", 5.5, 3n)).toBe(8.5);
        expect(v("add", 3n, 5)).toBe(8n);
        expect(() => v("add", 5, "a")).toThrow(
            new BTypeError("backolon.operator.binary.incompatible_types"),
        );
    });

    test("sub and rsub", () => {
        expect(v("sub", 5, 8)).toBe(-3);
        expect(v("sub", 5, 3n)).toBe(2n);
        expect(v("sub", 3n, 5)).toBe(-2n);
        expect(v("sub", 10n, 2.5)).toBe(7.5);
        expect(() => v("sub", 5, null)).toThrow(BTypeError);
    });

    test("mul and rmul", () => {
        expect(v("mul", 4, 2.5)).toBe(10);
        expect(v("mul", 4, 2n)).toBe(8n);
        expect(v("mul", 2n, 4)).toBe(8n);
        // a string on the right repeats: its reflected dunder handles it
        expect(v("mul", 4, "a")).toBe("aaaa");
        expect(() => v("mul", 4, {})).toThrow(
            "backolon.operator.binary.incompatible_types",
        );
    });

    test("div and rdiv: bigint division truncates, float division is JS", () => {
        expect(v("div", 5, 2)).toBe(2.5);
        expect(v("div", 5, 2n)).toBe(2n);
        expect(v("div", 5.5, 2n)).toBe(2.75);
        expect(v("div", 1, 0)).toBe(Infinity);
        expect(() => v("div", 5, 0n)).toThrow(
            new ValueError("backolon.operator.divide_by_zero"),
        );
        expect(v("div", 10n, 5)).toBe(2n);
        expect(v("div", 10, 2)).toBe(5);
        expect(() => v("div", 10n, 0)).toThrow(ValueError);
    });

    test("pow and rpow", () => {
        expect(v("pow", 2, 10)).toBe(1024);
        expect(v("pow", 2, 10n)).toBe(1024n);
        expect(v("pow", 9, 0.5)).toBe(3);
        expect(v("pow", 10n, 2)).toBe(100n);
        expect(v("pow", 2n, 10)).toBe(1024n);
    });

    test("mod: JS remainder for numbers, bigint remainder for bigints", () => {
        expect(v("mod", 7, 3)).toBe(1);
        expect(v("mod", 7.5, 2)).toBe(1.5);
        expect(v("mod", 7, 3n)).toBe(1n);
        expect(v("mod", 7n, 3)).toBe(1n);
        expect(() => v("mod", 7, 0n)).toThrow(
            new ValueError("backolon.operator.divide_by_zero"),
        );
        expect(() => v("mod", 7n, 0)).toThrow(
            new ValueError("backolon.operator.divide_by_zero"),
        );
    });

    test("bitwise and, or, xor use JS semantics for numbers", () => {
        expect(v("and", 6, 3)).toBe(2);
        expect(v("or", 6, 3)).toBe(7);
        expect(v("xor", 6, 3)).toBe(5);
        expect(v("or", 256, 0)).toBe(256);
        expect(v("and", 6, 3n)).toBe(2n);
        expect(v("or", 3n, 6)).toBe(7n);
        expect(() => v("or", 6, "a")).toThrow(
            "backolon.operator.binary.incompatible_types",
        );
    });

    test("shifts: the shift count is the right operand", () => {
        expect(v("shl", 1, 4)).toBe(16);
        expect(v("shr", 256, 4)).toBe(16);
        expect(v("shl", 1, 4n)).toBe(16n);
        expect(v("shr", 256n, 4)).toBe(16n);
        expect(v("shl", 2n, 3)).toBe(16n);
    });

    test("neg and abs", () => {
        expect(u((5).__neg__, 5)).toBe(-5);
        expect(u((-5).__abs__, -5)).toBe(5);
    });

    test("invert is JS bitwise not", () => {
        expect(u((5).__invert__, 5)).toBe(-6);
        expect(u((0).__invert__, 0)).toBe(-1);
    });

    test("comparisons across the numeric tower", () => {
        expect(v("lt", 5, 10n)).toBeTrue();
        expect(v("lt", 5, true)).toBeFalse();
        expect(v("ge", 5, 5n)).toBeTrue();
        expect(() => v("lt", 5, "a")).toThrow(
            new BTypeError("backolon.operator.binary.incompatible_types"),
        );
    });

    test("eq and ne: value equality for numerics, false for the rest", () => {
        expect(v("eq", 5, 5n)).toBeTrue();
        expect(v("eq", 5.5, 5n)).toBeFalse();
        expect(v("eq", 1, true)).toBeTrue();
        expect(v("eq", 1, "1")).toBeFalse();
        expect(v("ne", 1, "1")).toBeTrue();
        expect(v("ne", 1, 1n)).toBeFalse();
    });
});

describe("BigInt", () => {
    test("add, including the number mixing rules", () => {
        expect(v("add", 5n, 3n)).toBe(8n);
        expect(v("add", 5n, 3)).toBe(8n);
        expect(v("add", 5n, 3.5)).toBe(8.5);
        expect(v("add", 3, 5n)).toBe(8n);
        expect(() => v("add", 5n, "a")).toThrow(
            new BTypeError("backolon.operator.binary.incompatible_types"),
        );
    });

    test("sub, rsub, mul", () => {
        expect(v("sub", 5n, 10)).toBe(-5n);
        expect(v("sub", 3, 5n)).toBe(-2n);
        expect(v("sub", 3.5, 5n)).toBe(-1.5);
        expect(v("mul", 5n, 3)).toBe(15n);
        expect(v("mul", 5n, 1.5)).toBe(7.5);
    });

    test("div truncates and errors on zero", () => {
        expect(v("div", 5n, 2n)).toBe(2n);
        expect(v("div", 5n, 2)).toBe(2n);
        expect(v("div", 5n, 2.5)).toBe(2);
        expect(() => v("div", 5n, 0n)).toThrow(ValueError);
        expect(() => v("div", 5n, 0)).toThrow(
            new ValueError("backolon.operator.divide_by_zero"),
        );
        expect(v("div", 10n, 5n)).toBe(2n);
        expect(() => v("div", 10n, 0n)).toThrow(ValueError);
        expect(() => v("div", 5n, "a")).toThrow(
            new BTypeError("backolon.operator.binary.incompatible_types"),
        );
    });

    test("pow, mod, bitwise, shifts, invert", () => {
        expect(v("pow", 2n, 10n)).toBe(1024n);
        expect(v("pow", 2n, 10)).toBe(1024n);
        expect(v("mod", 7n, 3n)).toBe(1n);
        expect(v("mod", 7n, 3)).toBe(1n);
        expect(() => v("mod", 7n, 0n)).toThrow(ValueError);
        expect(v("and", 6n, 3n)).toBe(2n);
        expect(v("or", 6n, 3)).toBe(7n);
        expect(v("xor", 6, 3n)).toBe(5n);
        expect(v("shl", 1n, 4)).toBe(16n);
        expect(v("shr", 256, 4n)).toBe(16n);
        expect(u(5n.__invert__, 5n)).toBe(-6n);
    });

    test("neg, abs, comparisons, eq", () => {
        expect(u((-5n).__neg__, -5n)).toBe(5n);
        expect(u((-5n).__abs__, -5n)).toBe(5n);
        expect(v("lt", 5n, 5.5)).toBeTrue();
        expect(v("gt", 10n, true)).toBeTrue();
        expect(() => v("lt", 5n, "a")).toThrow(
            new BTypeError("backolon.operator.binary.incompatible_types"),
        );
        expect(v("eq", 5n, 5)).toBeTrue();
        expect(v("eq", 5n, 5.5)).toBeFalse();
        expect(v("eq", 0n, false)).toBeTrue();
        expect(v("ne", 5n, 5)).toBeFalse();
    });
});

describe("Boolean", () => {
    test("arithmetic delegates to Number with the value as 0/1", () => {
        expect(v("add", true, true)).toBe(2);
        expect(v("add", true, 1n)).toBe(2n);
        expect(v("sub", false, 1)).toBe(-1);
        expect(v("sub", 5, true)).toBe(4);
        expect(v("mul", true, 3)).toBe(3);
        expect(v("div", true, 2)).toBe(0.5);
        expect(u(true.__neg__, true)).toBe(-1);
        expect(u(false.__abs__, false)).toBe(false);
        expect(() => v("add", true, "a")).toThrow(BTypeError);
    });

    test("comparisons delegate too", () => {
        expect(v("eq", true, 1)).toBeTrue();
        expect(v("eq", false, 0n)).toBeTrue();
        expect(v("lt", true, 2)).toBeTrue();
        expect(v("ne", false, 0)).toBeFalse();
    });
});

describe("String", () => {
    test("add concatenates strings only", () => {
        expect(v("add", "ab", "cd")).toBe("abcd");
        expect(() => v("add", "ab", 1)).toThrow(
            new BTypeError("backolon.operator.binary.incompatible_types"),
        );
    });

    test("mul repeats, either way around", () => {
        expect(v("mul", "ab", 3)).toBe("ababab");
        expect(v("mul", "ab", -1)).toBe("");
        expect(v("mul", "ab", 2n)).toBe("abab");
        expect(v("mul", 3, "ab")).toBe("ababab");
        expect(() => v("mul", "ab", 1.5)).toThrow(
            new BTypeError("backolon.operator.binary.incompatible_types"),
        );
    });

    test("comparisons are lexicographic, eq is by value", () => {
        expect(v("lt", "abc", "abd")).toBeTrue();
        expect(v("ge", "abc", "abc")).toBeTrue();
        expect(() => v("lt", "a", 1)).toThrow(
            new BTypeError("backolon.operator.binary.incompatible_types"),
        );
        expect(v("eq", "a", "a")).toBeTrue();
        expect(v("eq", "a", 1)).toBeFalse();
        expect(v("ne", "a", 1)).toBeTrue();
    });
});

describe("Array", () => {
    test("add concatenates into a new array", () => {
        const a = [1, 2];
        expect(v("add", a, [3])).toEqual([1, 2, 3]);
        expect(a).toEqual([1, 2]);
        expect(() => v("add", a, 5)).toThrow(
            new BTypeError("backolon.operator.binary.incompatible_types"),
        );
    });

    test("mul repeats, either way around", () => {
        expect(v("mul", [1, 2], 2)).toEqual([1, 2, 1, 2]);
        expect(v("mul", [1], 0)).toEqual([]);
        expect(v("mul", [1], -3)).toEqual([]);
        expect(v("mul", 2, [1])).toEqual([1, 1]);
        expect(() => v("mul", [1], "a")).toThrow(
            new BTypeError("backolon.operator.binary.incompatible_types"),
        );
    });

    test("eq is elementwise, using each element's own __eq__", () => {
        expect(v("eq", [1, 2], [1, 2])).toBeTrue();
        expect(v("eq", [1, 2], [1, 3])).toBeFalse();
        expect(v("eq", [1], [1, 2])).toBeFalse();
        expect(v("eq", [[1]], [[1]])).toBeTrue();
        expect(v("eq", [1], 1)).toBeFalse();
        expect(v("ne", [1], [2])).toBeTrue();
    });
});

describe("Object defaults", () => {
    test("eq and ne are identity", () => {
        const o = { x: 1 };
        expect(cmp(o, o, "eq")).toBeTrue();
        expect(cmp(o, { x: 1 }, "eq")).toBeFalse();
        expect(cmp(o, { x: 1 }, "ne")).toBeTrue();
        const f = () => 1;
        expect(cmp(f, f, "eq")).toBeTrue();
    });

    test("the Object.prototype methods are not enumerable", () => {
        const keys: string[] = [];
        for (const k in {}) keys.push(k);
        expect(keys).toEqual([]);
    });
});

describe("totalOrdering", () => {
    const lt = (l: any, r: any) => cmp(l, r, "lt");
    const le = (l: any, r: any) => cmp(l, r, "le");
    const gt = (l: any, r: any) => cmp(l, r, "gt");
    const ge = (l: any, r: any) => cmp(l, r, "ge");
    const eq = (l: any, r: any) => cmp(l, r, "eq");
    const ne = (l: any, r: any) => cmp(l, r, "ne");

    test("answers from the operands' own comparison methods", () => {
        expect(lt(5, 10n)).toBeTrue();
        expect(lt(5, 5)).toBeFalse();
        expect(gt(5, 5)).toBeFalse();
        expect(ge(5, 5n)).toBeTrue();
        expect(eq(5, 5n)).toBeTrue();
        expect(ne(1, "1")).toBeTrue();
        expect(lt("abc", "abd")).toBeTrue();
        expect(gt("abc", "abd")).toBeFalse();
    });

    test("fills in the operators a type did not define", () => {
        // a type with only __lt__ and __eq__: every other operator is
        // derived by ruling outcomes out
        const sortable = (x: number): any => ({
            x,
            __lt__: new Builtin(function* (this: any, _ctx, other: any) {
                return typeof other?.x === "number"
                    ? this.x < other.x
                    : NotImplemented;
            }, ONE_ARG_SIG),
            __eq__: new Builtin(function* (this: any, _ctx, other: any) {
                return typeof other?.x === "number"
                    ? this.x === other.x
                    : NotImplemented;
            }, ONE_ARG_SIG),
        });
        expect(lt(sortable(1), sortable(2))).toBeTrue();
        // __lt__ alone settles these: the answer needs no __gt__ at all
        expect(gt(sortable(1), sortable(2))).toBeFalse();
        expect(le(sortable(1), sortable(2))).toBeTrue();
        expect(ge(sortable(1), sortable(2))).toBeFalse();
        // the reflected __lt__ on the right settles this one
        expect(gt(sortable(2), sortable(1))).toBeTrue();
        // equality itself is answered by __eq__...
        expect(eq(sortable(2), sortable(2))).toBeTrue();
        expect(ne(sortable(2), sortable(2))).toBeFalse();
        expect(eq(sortable(1), sortable(2))).toBeFalse();
        // ...but inside an ordered comparison, both orderings failing
        // settles the equality component by elimination
        expect(le(sortable(2), sortable(2))).toBeTrue();
        expect(ge(sortable(2), sortable(2))).toBeTrue();
        expect(ge(sortable(2), sortable(1))).toBeTrue();
    });

    test("the right operand's methods answer when the left has none", () => {
        // a type with only __gt__: a comparison against a plain object
        // is answered by the mirrored call, right.__gt__(left)
        const gtOnly = (x: number): any => {
            const o: any = { x };
            o.__gt__ = new Builtin(function* (this: any, _ctx, other: any) {
                return typeof other?.x === "number"
                    ? this.x > other.x
                    : NotImplemented;
            }, ONE_ARG_SIG);
            return o;
        };
        expect(lt({ x: 0 }, gtOnly(1))).toBeTrue();
        expect(lt({ x: 1 }, gtOnly(0))).toBeFalse();
    });

    test("throws when no method can decide the comparison", () => {
        expect(() => lt(5, "a")).toThrow(
            new BTypeError("backolon.operator.compare.wrong_type"),
        );
        // plain objects can be equated (identity) but not ordered
        const o = { x: 1 };
        expect(eq(o, o)).toBeTrue();
        expect(eq(o, { x: 1 })).toBeFalse();
        expect(() => lt(o, { x: 1 })).toThrow(
            new BTypeError("backolon.operator.compare.unorderable"),
        );
        expect(() => ge(o, { x: 1 })).toThrow(
            new BTypeError("backolon.operator.compare.unorderable"),
        );
    });

    test("eq and ne consult only __eq__ and __ne__, and give up to identity", () => {
        const calls: string[] = [];
        const o: any = { x: 1 };
        o.__lt__ = new Builtin(() => {
            calls.push("__lt__");
            return true;
        }, ONE_ARG_SIG);
        o.__eq__ = new Builtin(function* (this: any, _ctx, other: any) {
            return typeof other?.x === "number"
                ? this.x === other.x
                : NotImplemented;
        }, ONE_ARG_SIG);
        expect(eq(o, { x: 1 })).toBeTrue();
        expect(ne(o, { x: 1 })).toBeFalse();
        expect(ne(o, { x: 2 })).toBeTrue();
        // the ordering methods were never touched
        expect(calls).toEqual([]);
        // a type whose __eq__ always declines: equality is identity,
        // and eq/ne still do not throw
        const declines: any = {};
        declines.__eq__ = new Builtin(() => NotImplemented, ONE_ARG_SIG);
        expect(eq(declines, {})).toBeFalse();
        expect(ne(declines, {})).toBeTrue();
        expect(eq(declines, declines)).toBeTrue();
    });

    test("a subclass right operand's reflected methods take priority", () => {
        const calls: string[] = [];
        const recorder = (label: string, result: boolean) =>
            new Builtin(() => {
                calls.push(label);
                return result;
            }, ONE_ARG_SIG);
        class base {
            __lt__ = recorder("base.__lt__", true);
            __eq__ = recorder("base.__eq__", false);
        }
        class sub extends base {
            __gt__ = recorder("sub.__gt__", true);
            __eq__ = recorder("sub.__eq__", false);
        }
        const a = new base();
        const b = new sub();
        // b's type is a subclass of a's, so b's reflected __gt__
        // answers before a's __lt__ is ever tried
        expect(lt(a, b)).toBeTrue();
        expect(calls).toEqual(["sub.__gt__"]);
        // the other way around the left operand keeps priority: b's
        // (inherited) __lt__ answers first
        calls.length = 0;
        expect(lt(b, a)).toBeTrue();
        expect(calls).toEqual(["base.__lt__"]);
        // the same priority applies to equality
        calls.length = 0;
        expect(eq(a, b)).toBeFalse();
        expect(calls).toEqual(["sub.__eq__"]);
    });
});

test("member access on a primitive does not panic", () => {
    const vm = makeVMWithBuiltins();
    // used to panic: Reflect.has called on the primitive 8
    expect(() => vm.evalStr(".8.8", undefined, true)).not.toThrow();
});

test("astronomically large exact results are a math error, not a panic", () => {
    expect(() => vm.evalStr("88**88**88", undefined, true)).toThrow(
        "backolon.operator.result_too_big",
    );
});

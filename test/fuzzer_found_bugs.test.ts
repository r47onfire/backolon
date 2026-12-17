import { expect, test } from "bun:test";
import { isSymbolBoring, OverflowError, symbolRepr } from "../src";
import { testTest } from "./utils";

testTest(test, "member access on a primitive does not panic", (vm) => {
    // used to panic: Reflect.has called on the primitive 8
    expect(() => vm.evalStr(".8.8", {}, true)).not.toThrow();
});
testTest(
    test,
    "astronomically large exact results are a math error, not a panic",
    (vm) => {
        expect(() => vm.evalStr("88**88**88", {}, true)).toThrow(
            "backolon.operator.result_too_big",
        );
    },
);
testTest(test, "member access through undefined does not panic", (vm) => {
    expect(() => vm.evalStr("8 . 8 . 8", {}, true)).toThrow(
        "backolon.eval.no_attribute",
    );
});
testTest(test, "length of undefined does not panic", (vm) => {
    expect(() => vm.evalStr("#8 .8", {}, true)).toThrow(
        "backolon.eval.no_length",
    );
});
testTest(
    test,
    "0b/0x with no valid digits is a syntax error, not a panic",
    (vm) => {
        expect(() => vm.evalStr("0b8", {}, true)).toThrow(
            "backolon.syntax.unparsed",
        );
        expect(() => vm.evalStr("0xG", {}, true)).toThrow(
            "backolon.syntax.unparsed",
        );
    },
);
testTest(test, "mul repetition result is capped, not an OOM", (vm) => {
    expect(() => vm.evalStr("`a * 88**8", {}, true)).toThrow(
        new OverflowError("backolon.operator.result_too_big"),
    );
    expect(() => vm.evalStr("[8] * 88**8", {}, true)).toThrow(
        new OverflowError("backolon.operator.result_too_big"),
    );
});
test("symbol repr helpers accept a boxed symbol (sloppy-mode this)", () => {
    // In the CommonJS fuzzer bundle, Symbol.prototype.__repr__/__boring__
    // run sloppy-mode, so `this` arrives boxed and Symbol.keyFor throws.
    const boxed = Object(Symbol.for("ready")) as symbol;
    expect(isSymbolBoring(boxed)).toBe(true);
    expect(symbolRepr(boxed)).toBe(":ready");
    expect(symbolRepr(Object(Symbol("ready")) as symbol)).toBe("::ready");
});

testTest(
    test,
    "unterminated let value is a syntax error, not a panic",
    (vm) => {
        expect(() => vm.evalStr("let a = (5", {}, true)).toThrow(
            "backolon.syntax.unparsed",
        );
    },
);

testTest(
    test,
    "calling a class without ::() is a TypeError, not a panic",
    (vm) => {
        class Host {
            x = 1;
        }
        // JS class from the builtins (the fuzzer crash: IndexError()), a
        // host class, and a bound host class (whose source hides that it
        // is one).
        expect(() => vm.evalStr("IndexError()", {}, true)).toThrow(
            "backolon.class.not_callable",
        );
        expect(() => vm.evalStr("Host()", { Host }, true)).toThrow(
            "backolon.class.not_callable",
        );
        expect(() =>
            vm.evalStr("BoundHost()", { BoundHost: Host.bind(null) }, true),
        ).toThrow("backolon.class.not_callable");
        // Catchable, and ::() construction still works.
        expect(
            vm.evalStr(
                "try IndexError() catch e = TypeError do 42 end end",
                {},
                true,
            ),
        ).toBe(42);
        expect(vm.evalStr("Host::().x", { Host }, true)).toBe(1);
        expect(
            vm.evalStr("BoundHost::().x", { BoundHost: Host.bind(null) }, true),
        ).toBe(1);
    },
);

testTest(
    test,
    "constructing a non-constructor is a TypeError, not a panic",
    (vm) => {
        const arrow = () => 1;
        expect(() => vm.evalStr("arrow::()", { arrow }, true)).toThrow(
            "backolon.call.not_constructible",
        );
        expect(() =>
            vm.evalStr("bound::()", { bound: arrow.bind(null) }, true),
        ).toThrow("backolon.call.not_constructible");
        expect(vm.evalStr("arrow()", { arrow }, true)).toBe(1);
    },
);

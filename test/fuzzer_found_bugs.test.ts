import { expect, test } from "bun:test";
import { OverflowError } from "../src";
import { makeVMWithBuiltins, testTest } from "./utils";

testTest(test, "member access on a primitive does not panic", (vm) => {
    // used to panic: Reflect.has called on the primitive 8
    expect(() => vm.evalStr(".8.8", undefined, true)).not.toThrow();
});
testTest(
    test,
    "astronomically large exact results are a math error, not a panic",
    (vm) => {
        expect(() => vm.evalStr("88**88**88", undefined, true)).toThrow(
            "backolon.operator.result_too_big",
        );
    },
);
testTest(test, "member access through undefined does not panic", (vm) => {
    expect(() => vm.evalStr("8 . 8 . 8", undefined, true)).toThrow(
        "backolon.eval.no_attribute",
    );
});
testTest(test, "length of undefined does not panic", (vm) => {
    expect(() => vm.evalStr("#8 .8", undefined, true)).toThrow(
        "backolon.eval.no_length",
    );
});
testTest(
    test,
    "0b/0x with no valid digits is a syntax error, not a panic",
    (vm) => {
        expect(() => vm.evalStr("0b8", undefined, true)).toThrow(
            "backolon.syntax.unparsed",
        );
        expect(() => vm.evalStr("0xG", undefined, true)).toThrow(
            "backolon.syntax.unparsed",
        );
    },
);
testTest(test, "mul repetition result is capped, not an OOM", (vm) => {
    expect(() => vm.evalStr("`a * 88**8", undefined, true)).toThrow(
        new OverflowError("backolon.operator.result_too_big"),
    );
    expect(() => vm.evalStr("[8] * 88**8", undefined, true)).toThrow(
        new OverflowError("backolon.operator.result_too_big"),
    );
});

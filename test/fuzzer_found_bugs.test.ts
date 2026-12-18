import { expect, test } from "bun:test";
import { isSymbolBoring, OverflowError, symbolRepr } from "../src";
import {
    FUZZ_PARSE_OPTIONS,
    installFuzzStepLimit,
    makeVMWithBuiltins,
    runSync,
    testTest,
} from "./utils";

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
testTest(
    test,
    "sequence growth is capped by element cost, not just count",
    (vm) => {
        expect(() => vm.evalStr("[1] * 33554432", {}, true)).toThrow(
            "backolon.operator.result_too_big",
        );
        expect(() =>
            vm.evalStr("let s = [1] * 16777216\ns + s", {}, true),
        ).toThrow("backolon.operator.result_too_big");
        expect(() =>
            vm.evalStr('let s = "x"\nwhile true\n    s = s + s\nend', {}, true),
        ).toThrow("backolon.operator.result_too_big");
        expect(vm.evalStr("#([1] * 1000) + #(`a * 1000)")).toBe(2000);
    },
);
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
    "calling a native constructor without ::() is a TypeError, not a panic",
    (vm) => {
        // The fuzzer crash: URL() -- a native function constructor, not
        // class syntax, so isJSClass misses it. Same for the rest of the
        // constructor-only natives, bound ones (no prototype to detect),
        // and Proxy (no prototype either).
        const host = {
            Map,
            Set,
            WeakMap,
            Promise,
            Proxy,
            AggregateError,
            Uint8Array,
            DataView,
            TextEncoder,
            Segmenter: Intl.Segmenter,
            BoundURL: URL.bind(null),
            BoundMap: Map.bind(null),
            AbortSignal,
        };
        for (const name of Object.keys(host))
            expect(() => vm.evalStr(`${name}()`, host, true)).toThrow(
                "backolon.class.not_callable",
            );
        // Catchable, and ::() construction still works.
        expect(
            vm.evalStr("try URL() catch e = TypeError do 42 end end", {}, true),
        ).toBe(42);
        expect(
            vm.evalStr('URL::("https://example.com/").hostname', {}, true),
        ).toBe("example.com");
        expect(vm.evalStr("Map::().size", host, true)).toBe(0);
        expect(vm.evalStr("Uint8Array::(3).length", host, true)).toBe(3);
        expect(
            vm.evalStr('TextEncoder::().encode("hi").length', host, true),
        ).toBe(2);
        // Abstract interface objects are not constructible either.
        expect(() => vm.evalStr("AbortSignal::()", host, true)).toThrow(
            "backolon.call.not_constructible",
        );
    },
);

testTest(test, "callable natives stay callable", (vm) => {
    const host = {
        Symbol,
        BigInt,
        Array,
        Object,
        String,
        Number,
        Boolean,
        RegExp,
        Date,
        Error,
        TypeError,
        NumberFormat: Intl.NumberFormat,
    };
    expect(vm.evalStr('Symbol("x") == Symbol("x")', host, true)).toBe(false);
    expect(vm.evalStr("BigInt(1) + BigInt(2)", host, true)).toBe(3n);
    expect(vm.evalStr("#Array(1, 2)", host, true)).toBe(2);
    expect(vm.evalStr("#Object.keys(Object())", host, true)).toBe(0);
    expect(vm.evalStr("String(1)", host, true)).toBe("1");
    expect(vm.evalStr('Number("2")', host, true)).toBe(2);
    expect(vm.evalStr("Boolean(1)", host, true)).toBe(true);
    expect(vm.evalStr('RegExp("a").test("cat")', host, true)).toBe(true);
    expect(typeof vm.evalStr("Date()", host, true)).toBe("string");
    expect(vm.evalStr('Error("x").message', host, true)).toBe("x");
    expect(vm.evalStr('TypeError("x").message', host, true)).toBe("x");
    expect(vm.evalStr("NumberFormat().format(1234.5)", host, true)).toContain(
        "1",
    );
    // ...but Symbol/BigInt are still not constructors.
    expect(() => vm.evalStr("Symbol::()", host, true)).toThrow(
        "backolon.call.not_constructible",
    );
    expect(() => vm.evalStr("BigInt::(1)", host, true)).toThrow(
        "backolon.call.not_constructible",
    );
});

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

testTest(
    test,
    "core:grammar regex() without a RegExp is a TypeError, not a panic",
    (vm) => {
        // The fuzzer crash: g.regex() reached Nebula's factory, which
        // dereferences pattern.source; the raw Javascript throw became a
        // panic. A non-RegExp silently built a broken literal instead.
        const call = (expr: string) =>
            vm.evalStr(`let g = import "core:grammar"\n${expr}`, {}, true);
        expect(() => call("g.regex()")).toThrow(
            "backolon.call.missing_argument",
        );
        expect(() => call("g.regex(1)")).toThrow("backolon.grammar.bad_regex");
        expect(() => call('g.regex("x")')).toThrow(
            "backolon.grammar.bad_regex",
        );
        // Catchable, and a real pattern still builds a combinator.
        expect(call("try g.regex() catch e = TypeError do 42 end end")).toBe(
            42,
        );
        expect(call("g.regex(/a+/).op")).toBe("literal");
    },
);

testTest(test, "catastrophic backtracking protection", (vm) => {
    // "f(fn(x)\n" repeated: each level can be entered through two
    // histories that rebind the same dynamic names, which used to
    // multiply memo contexts exponentially (n=9 took seconds, the
    // fuzzer ate tens of gigabytes). The effective-bindings memo key
    // makes it linear, and the parse work budget bounds what is left:
    // at the default budget the depth bound trips, and at the fuzzer
    // budget even n=10 is a quick syntax error.
    const repro = (n: number) => "f(fn(x)\n".repeat(n);
    expect(() => vm.evalStr(repro(50), {}, true)).toThrow(
        "backolon.syntax.fatal",
    );
    expect(() => vm.evalStr(repro(10), {}, true, FUZZ_PARSE_OPTIONS)).toThrow(
        "backolon.syntax.fatal",
    );
    expect(() => vm.evalStr(repro(20), {}, true, FUZZ_PARSE_OPTIONS)).toThrow(
        "backolon.syntax.fatal",
    );
    // the fuzzer entry point swallows it as a program fault
    expect(() => runSync(repro(50), true, FUZZ_PARSE_OPTIONS)).not.toThrow();
});

testTest(
    test,
    "for header without an assignment is a syntax error, not a panic",
    (vm) => {
        const crash =
            "let total = 0\n" +
            'for x " [1, 2, 3]\n' +
            "    total += x\n" +
            "end\n" +
            "print total\n" +
            'print 1 < 2 ? "yes" : =no"\n';
        expect(() => vm.evalStr(crash, {}, true)).toThrow(
            "backolon.syntax.unparsed",
        );
        expect(() => runSync(crash, true, FUZZ_PARSE_OPTIONS)).not.toThrow();
        for (const src of [
            "for x end",
            "for x do 1 end",
            "for x.y do 1 end",
            "for f(x) do 1 end",
            "for x + y do 1 end",
        ])
            expect(() => vm.evalStr(src, {}, true)).toThrow(
                "backolon.syntax.unparsed",
            );
    },
);

testTest(
    test,
    "fuzz step limit stops infinite tail recursion and loops, not a crash",
    (vm) => {
        installFuzzStepLimit(vm);
        for (const src of [
            // oops! we never hit 0 exactly
            "let loop = fn(n, acc = 0) n == 0 ? acc : loop(n - 7, acc + 1) end\nloop(100000)",
            "while true\nend",
            "let x = 0\nwhile x >= 0\n    x += 1\nend",
            // catching the limit and looping re-trips outside the try
            "while true\n    try while true\n        end catch e = RuntimeError do 0 end\nend",
            "let g = fn(n) g(n + 1) end\nlet f = fn()\n    try g(0) catch e = RuntimeError do 0 end\n    f()\nend\nf()",
        ])
            expect(() => vm.evalStr(src, {}, true)).toThrow(
                "backolon.eval.step_limit",
            );
        // the fuzzer entry point swallows it as a program fault
        expect(() =>
            runSync(
                "let f = fn(n) f(n + 1) end\nf(0)",
                true,
                FUZZ_PARSE_OPTIONS,
            ),
        ).not.toThrow();
    },
);

test("fuzz allocation budget stops retained-allocation OOMs, not a crash", () => {
    for (const src of [
        // each repeat is under the per-operation cap; retaining them
        // in a loop is what OOMed the fuzzer with no crash artifact
        'let keep = []\nfor i = range(100)\n    keep += ["x" * 10000000]\nend',
        // materializing a huge iterable
        "sorted(range(100000000))",
        // repr of a huge value
        'repr("x" * 100000000)',
    ]) {
        const vm = makeVMWithBuiltins();
        installFuzzStepLimit(vm);
        expect(() => vm.evalStr(src, {}, true)).toThrow(
            "backolon.eval.step_limit",
        );
    }
    const vm = makeVMWithBuiltins();
    installFuzzStepLimit(vm);
    // one huge host construction, no loop to audit (host-exposed ctor)
    expect(() =>
        vm.evalStr("Uint8Array::(100000000)", { Uint8Array }, true),
    ).toThrow("backolon.eval.step_limit");
    // bytes construction is capped in the language itself
    expect(() => vm.evalStr("bytes::(200000000)", {}, true)).toThrow(
        "backolon.operator.result_too_big",
    );
});

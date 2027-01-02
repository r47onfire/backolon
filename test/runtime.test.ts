import { describe, expect, test } from "bun:test";
import {
    ARGUMENTS_SIG,
    AttributeError,
    BackolonErrorMessageKey,
    Block,
    BTypeError,
    Builtin,
    IndexError,
    ItemRef,
    KeyError,
    KeyboardInterrupt,
    Lambda,
    MacroWrapper,
    Module,
    NameError,
    NativelyCallable,
    NO_ARGS_SIG,
    None,
    NotImplemented,
    NotImplementedError,
    ONE_ARG_SIG,
    Ref,
    StackEntryKind,
    type Signature,
    type TaskGen,
} from "../src";
import {
    evalIn,
    MAIN,
    main,
    parseSource,
    testTest,
    TestVM,
    vfsURL,
} from "./utils";

/**
 * Evaluate `src`, expecting the given result value and printed lines. The
 * printed lines are consumed, so one VM can run several programs.
 */
const expectEval = (
    vm: TestVM,
    src: string,
    result: any,
    expectedOut: string[],
    bindings = {},
) => {
    expect(vm.evalStr(src, bindings)).toEqual(result);
    expect(vm.out).toEqual(expectedOut);
    vm.out.length = 0;
};

const expectEvalError = (
    vm: TestVM,
    src: string,
    error: BackolonErrorMessageKey | RegExp,
    bindings = {},
) => {
    expect(() => vm.evalStr(src, bindings, true)).toThrow(error);
};

const mockBuiltin = () => {
    const result = {
        fn: new Builtin((): number => ++result.count, NO_ARGS_SIG),
        count: 0,
    };
    return result;
};

describe("modules", () => {
    testTest(test, "startThread with source runs a module", async (vm) => {
        const task = vm.startThread(vfsURL("repl.bk"), "123");
        await vm.waitForAll();
        expect(task.done).toBeTrue();
        expect(task.result).toBeInstanceOf(Module);
        expect(task.result.parent).toBeNull();
    });

    testTest(
        test,
        "startThread loads a module through the finder",
        async (vm) => {
            main(vm, "123");
            const task = vm.startThread(MAIN);
            await vm.waitForAll();
            expect(task.done).toBeTrue();
            expect(task.result).toBeInstanceOf(Module);
            expect(task.result.parent).toBeNull();
        },
    );
});

describe("eval", () => {
    testTest(test, "number literals", (vm) => {
        expectEval(vm, "123", 123, []);
        expectEval(vm, "1.5", 1.5, []);
        expectEval(vm, "0.1", 0.1, []);
        expectEval(vm, "1e3", 1000, []);
        expectEval(vm, "0x12323", 0x12323, []);
        expectEval(vm, "0b101", 0b101, []);
        // too big for a double to hold exactly: stays a bigint
        expectEval(
            vm,
            "1000000000000000000000000000000",
            1000000000000000000000000000000n,
            [],
        );
    });

    testTest(test, "boolean literals", (vm) => {
        expectEval(vm, "true", true, []);
        expectEval(vm, "True", true, []);
        expectEval(vm, "TRUE", true, []);
        expectEval(vm, "false", false, []);
        expectEval(vm, "False", false, []);
        expectEval(vm, "FALSE", false, []);
    });

    testTest(test, "raw strings take escapes literally", (vm) => {
        expectEval(vm, "'hello'", "hello", []);
        expectEval(vm, "'it\\'s'", "it's", []);
        // a raw string's backslash is simply dropped before the next char
        expectEval(vm, "'a\\nb'", "anb", []);
    });

    testTest(test, "interpolated strings process escapes", (vm) => {
        expectEval(vm, '"hello"', "hello", []);
        expectEval(vm, '"a\\nb"', "a\nb", []);
        expectEval(vm, '"\\x41\\u0042\\u{43}"', "\x41\u0042\u{43}", []);
        expectEval(vm, '"\\a"', "\x07", []);
    });

    testTest(test, "interpolation evaluates and stringifies", (vm) => {
        expectEval(vm, '"\\(123)"', "123", []);
        expectEval(vm, "\"\\('a')b\"", "ab", []);
        expect(vm.evalStr('"x is \\(x)"', { x: 41 })).toBe("x is 41");
    });

    testTest(test, "regex literals", (vm) => {
        const re = vm.evalStr("/ab+c/gi");
        expect(re).toBeInstanceOf(RegExp);
        expect(re.source).toBe("ab+c");
        expect(re.flags).toBe("gi");
        expect(vm.out).toEqual([]);
    });

    testTest(test, "parentheses and sequencing", (vm) => {
        expectEval(vm, "(123)", 123, []);
        expectEval(vm, "(('a'; 'b'))", "b", []);
        expectEval(vm, "1; 2; 3", 3, []);
        expectEval(vm, "1\n2\n3", 3, []);
        expectEval(vm, "## a comment\n123", 123, []);
    });

    testTest(test, "names resolve in the environment", (vm) => {
        expectEval(vm, "x", 41, [], { x: 41 });
        expectEvalError(vm, "y", "backolon.variable.nonexistent");
        expectEvalError(vm, "null", "backolon.variable.nonexistent");
    });
});

testTest(test, "call", (vm) => {
    expectEval(vm, "print print 1 + 2 * 3, 4", undefined, ["7 4", "void"]);
});

testTest(test, "multiple call arguments", (vm) => {
    const result = vm.evalStr(
        "print(1, 2)\nprint (1, 2)\nprint 1, 2\nprint()\nprint",
    );
    expect(result).toBe(vm.print);
    expect(vm.out).toEqual(["1 2", "1 2", "1 2", ""]);
});

testTest(test, "associativity", (vm) => {
    expectEval(vm, "print(1 + 2 + 3)\nprint(2 ** 3 ** 2)", undefined, [
        "6",
        "512",
    ]);
});
testTest(test, "empty result", (vm) => {
    expectEval(vm, "", null, []);
    expectEval(vm, "## nothing but a comment", null, []);
    expectEval(vm, "1 ## trailing comment", 1, []);
});
testTest(test, "trivial return value", (vm) => {
    expectEval(vm, "123", 123, []);
});
testTest(test, "semicolon terminates implicit calls", (vm) => {
    expectEval(vm, "print 1; print 2", undefined, ["1", "2"]);
});
testTest(test, "separators insert missing call arguments", (vm) => {
    expectEval(vm, "print(,); print(1,,2);", undefined, ["void", "1 void 2"]);
});
testTest(test, "consecutive semicolons are allowed", (vm) => {
    expectEval(vm, "print 1;;;;;;;;;print 2", undefined, ["1", "2"]);
});
describe("calling functions", () => {
    testTest(test, "'print' prints and returns undefined", (vm) => {
        expectEval(vm, "print 1; print (print 2)", undefined, [
            "1",
            "2",
            "void",
        ]);
    });
    testTest(
        test,
        "sequencing works with newline also instead of semicolons",
        (vm) => {
            expectEval(vm, "print 1\nprint 2\n", undefined, ["1", "2"]);
        },
    );
    testTest(test, "call 'print' with 0 arguments prints newline", (vm) => {
        expectEval(vm, "print()", undefined, [""]);
    });
    testTest(test, "'print' with varargs", (vm) => {
        expectEval(vm, "print 1; print 2, 3; print 4, 5, 6", undefined, [
            "1",
            "2 3",
            "4 5 6",
        ]);
    });
});
describe("variables", () => {
    testTest(test, "declaration return value", (vm) => {
        expectEval(vm, "let a = 1", 1, []);
    });
    testTest(test, "redeclaration does not throw", (vm) => {
        expectEval(vm, "let a = 1; print a; let a = 2; print a;", undefined, [
            "1",
            "2",
        ]);
    });
    testTest(test, "new scopes are not created by inner blocks", (vm) => {
        expectEval(vm, "(let a = 1; print a); (a = 2; print a);", undefined, [
            "1",
            "2",
        ]);
    });
    testTest(test, "can only declare a name", (vm) => {
        expectEvalError(
            vm,
            "let 1 = 2",
            "backolon.variable.invalid_declaration",
        );
    });
    testTest(test, "literal is not assignable", (vm) => {
        expectEvalError(vm, "5 = 3", "backolon.variable.invalid_assignment");
    });
    testTest(test, "declarations override globals", (vm) => {
        expectEvalError(
            vm,
            "let print = 1; print 1",
            "backolon.call.not_callable",
        );
    });
    testTest(test, "reassignment", (vm) => {
        expectEval(vm, "let a = 1; print a; a = 2; print a = 3; a", 3, [
            "1",
            "3",
        ]);
    });
    testTest(test, "assignment can span multiple lines", (vm) => {
        expectEval(vm, "let a = 0; a =\n3; a", 3, []);
    });
    testTest(test, "assignment is right associative", (vm) => {
        expectEval(vm, "let a = 0; let b = 0; a = b = 1", 1, []);
        expectEval(vm, "let a = 0; let b = 0; a = b = 1; b", 1, []);
    });
    testTest(test, "assignment requires the variable to exist", (vm) => {
        expectEvalError(
            vm,
            "thisWasNotDeclared = 1",
            "backolon.variable.nonexistent",
        );
    });
});
describe("errors", () => {
    describe("throw", () => {
        testTest(test, "throw and catch", (vm) => {
            expect(
                evalIn(
                    vm,
                    "try\n    throw ValueError::() \ncatch ValueError\n    42\nend",
                ),
            ).toBe(42);
        });

        testTest(test, "throw can be resumed", (vm) => {
            expect(
                evalIn(
                    vm,
                    "try throw(ValueError::()) + 1 catch e = ValueError do resume(41) end end",
                ),
            ).toBe(42);
        });

        testTest(test, "throw of a non-error is a TypeError", (vm) => {
            expect(() => evalIn(vm, "throw 5")).toThrow(
                "backolon.throw.not_an_error",
            );
        });
    });
});
describe("loops", () => {
    testTest(test, "break and continue", (vm) => {
        expect(
            vm.evalStr(
                "let out = []\n" +
                    "for x = [1, 2, 3, 4] do if x == 3 then break() end; out = out + [x] end\n" +
                    "out",
            ),
        ).toEqual([1, 2]);
        expect(
            vm.evalStr(
                "let out = []\n" +
                    "for x = [1, 2, 3] do if x == 2 then continue() end; out = out + [x] end\n" +
                    "out",
            ),
        ).toEqual([1, 3]);
        expect(
            vm.evalStr(
                "let i = 0\nwhile true do i += 1; if i > 2 then break(i * 10) end end",
            ),
        ).toBe(30);
        expect(
            vm.evalStr(
                "let out = []\nlet i = 0\n" +
                    "while i < 4 do i += 1; if i == 2 then continue() end; out = out + [i] end\n" +
                    "out",
            ),
        ).toEqual([1, 3, 4]);
    });
});
describe("lambdas", () => {
    testTest(test, "create and call lambdas", (vm) => {
        expectEval(vm, "(fn() 1 end)()", 1, []);
        expectEval(vm, "let f = fn(x) x end; f 41", 41, []);
    });
    testTest(test, "'return' stops execution and returns the value", (vm) => {
        expectEval(vm, "(fn() return 3; print 1 end)()", 3, []);
    });
    testTest(test, "closed-over scopes can be accessed and mutated", (vm) => {
        expectEval(
            vm,
            "let callWithThree = fn(f) f 3 end; let outer = 0; callWithThree fn(three) outer = three end; outer",
            3,
            [],
        );
    });
    testTest(test, "lambda default parameters", (vm) => {
        expectEval(vm, "let f = fn(a = 3) a end; f()", 3, []);
        expectEval(vm, "let f = fn(a = 3) a end; f 4", 4, []);
    });
    testTest(
        test,
        "lambdas are terminated by a newline like everything else",
        (vm) => {
            expectEval(
                vm,
                "let f = fn(x) print x, 'hi' end\nf 1\nf 2",
                undefined,
                ["1 hi", "2 hi"],
            );
        },
    );
    testTest(test, "macro splat", (vm) => {
        const rest = vm.evalStr("let f = fn(...`rest) rest end; f(1, x + 2)");
        expect(rest.map((n: any) => n.type)).toEqual(["int", "add"]);
    });
    testTest(test, "block splat", (vm) => {
        expectEval(
            vm,
            "let f = fn(...^bs) let m = [`a: 2, `b: 4] in bs.(0)(m) + bs.(1)(m) end end; f(1 + a, 3 + b)",
            10,
            [],
        );
    });
    testTest(test, "macro splat lazy computed error", (vm) => {
        expectEvalError(
            vm,
            "let f = fn(...`rest) rest end; f(...[1, 2])",
            "backolon.call.lazy_computed",
        );
    });
    testTest(test, "macro keyword splat", (vm) => {
        const kw = vm.evalStr("let f = fn(...:`kw) kw end; f(a: 1)");
        expect(kw.a.type).toBe("int");
    });
    testTest(test, "@key", (vm) => {
        const f = vm.evalStr("fn() @name end");
        expect(vm.call(f, { name: "foo" }, [], f.closureEnv)).toBe("foo");
    });
    testTest(test, "@(key)", (vm) => {
        const f = vm.evalStr("let k = 'name'; fn() @(k) end");
        expect(vm.call(f, { name: "foo" }, [], f.closureEnv)).toBe("foo");
    });
    testTest(test, "@name write", (vm) => {
        const f = vm.evalStr("fn() @count += 1 end");
        const obj = { count: 41 };
        vm.call(f, obj, [], f.closureEnv);
        expect(obj.count).toBe(42);
    });
    testTest(test, "@name with no this", (vm) => {
        expectEvalError(vm, "(fn() @name end)()", "backolon.eval.no_this");
    });
    testTest(test, ".options", (vm) => {
        const f = vm.evalStr("fn(mode: [`fast: 40 + a, `slow: 7]) mode");
        expectEval(vm, "f(.slow)", 7, [], { f });
        expectEval(vm, "let a = 2; f(.fast)", 42, [], { f });
        expectEval(vm, "f(1)", 1, [], { f });
        expectEvalError(vm, "f(.nope)", "backolon.call.no_such_option", { f });
    });
    testTest(test, ".options with a default", (vm) => {
        expectEval(vm, "let f = fn(mode: [`fast: 1] = 9) mode end; f()", 9, []);
        expectEval(
            vm,
            "let f = fn(mode: [`fast: 1] = 9) mode end; f(.fast)",
            1,
            [],
        );
    });
    testTest(test, "a method call's receiver is the lambda's this", (vm) => {
        expectEval(
            vm,
            "let o = [name: 'foo', get: fn() @name end]; o.get()",
            "foo",
            [],
        );
        expectEval(
            vm,
            "let a = [b: [name: 'foo', get: fn() @name end]]; a.b.get()",
            "foo",
            [],
        );
    });
    describe("callable from Javascript", () => {
        testTest(test, "instanceof", (vm) => {
            const f = vm.evalStr("fn(a, b) a + b end");
            expect(typeof f).toBe("function");
            expect(f).toBeInstanceOf(Lambda);
            expect(f).toBeInstanceOf(NativelyCallable);
        });
        testTest(test, "call", (vm) => {
            const add = vm.evalStr("fn(a, b) a + b end");
            expect(add(2, 3)).toBe(5);
        });
        testTest(test, "defaults and rest parameters", (vm) => {
            const f = vm.evalStr("fn(a, b = 10, ...rest) [a, b, rest] end");
            expect(f(1)).toEqual([1, 10, []]);
            expect(f(1, 2, 3, 4)).toEqual([1, 2, [3, 4]]);
        });
        testTest(test, "closures", (vm) => {
            const counter = vm.evalStr("let n = 0; fn() n = n + 1 end");
            counter();
            counter();
            expect(counter()).toBe(3);
        });
        testTest(test, "curried", (vm) => {
            const adder = vm.evalStr("fn(a) fn(b) a + b end");
            expect(adder(2)(3)).toBe(5);
        });
        testTest(test, "inout", (vm) => {
            const twice = (f: any, x: any) => f(f(x));
            expectEval(vm, "twice(fn(x) x * 3 end, 2)", 18, [], { twice });
        });
        testTest(test, "errors bubble up", (vm) => {
            const f = vm.evalStr("fn() missing_name end");
            let caught: any;
            try {
                f();
            } catch (e) {
                caught = e;
            }
            expect(caught).toBeInstanceOf(NameError);
            expect(caught.message).toBe("backolon.variable.nonexistent");
        });
        testTest(test, "builtins cannot be called from JS", (vm) => {
            expect(() => (vm.print as any)(1)).toThrow(NotImplementedError);
        });
    });
});
describe("macro results", () => {
    const makeExpand = () => {
        const x = new Builtin(
            ((_ctx: any, form: any) => new MacroWrapper(form)) as any,
            {
                byName: { x: { kind: "macro" } },
                head: ["x"],
                tail: [],
            } as Signature<any, any>,
        );
        x.name = "expand";
        return x;
    };
    testTest(test, "expands at the call site", (vm) => {
        expect(
            vm.evalStr("let y = 11; (fn() expand y end)()", {
                expand: makeExpand(),
            }),
        ).toBe(11);
    });
    testTest(test, "can expand into another macro call", (vm) => {
        expect(
            vm.evalStr("let y = 6; expandTwice whatever", {
                expand: makeExpand(),
                expandTwice: new Builtin(
                    ((_ctx: any, _form: any) =>
                        new MacroWrapper(
                            parseSource("expand y").children![0]!,
                        )) as any,
                    {
                        byName: { x: { kind: "macro" } },
                        head: ["x"],
                        tail: [],
                    } as Signature<any, any>,
                ),
            }),
        ).toBe(6);
    });
    describe("macro()", () => {
        testTest(test, "expands in the caller", (vm) => {
            expect(
                vm.evalStr("let x = 5; let f = fn() macro(`x) end; f()"),
            ).toBe(5);
            // the callee's own x does not capture the expansion
            expect(
                vm.evalStr(
                    "let x = 5; let f = fn() let x = 99; macro(`x) end; f()",
                ),
            ).toBe(5);
            // explicit return carries it too
            expect(
                vm.evalStr("let x = 7; let f = fn() return macro(`x) end; f()"),
            ).toBe(7);
        });
        testTest(test, "forwards a macro parameter", (vm) => {
            expect(
                vm.evalStr("let x = 5; let f = fn(`v) macro(v) end; f(x + 1)"),
            ).toBe(6);
        });
        testTest(test, "of a template unquotes here, expands there", (vm) => {
            expect(
                vm.evalStr(
                    "let f = fn(y) macro({x + $y}) end; let x = 1; f(10)",
                ),
            ).toBe(11);
            expect(
                vm.evalStr(
                    "let f = fn() macro({x; x + 1}) end; let x = 3; f()",
                ),
            ).toBe(4);
        });
        testTest(test, "of a non-form is a TypeError", (vm) => {
            expectEvalError(vm, "macro(5)", "backolon.macro.not_a_form");
        });
        testTest(test, "expansion is attributed to the function", (vm) => {
            let caught: any;
            const src = "let f = fn() macro(`missing_name) end; f()";
            try {
                vm.evalStr(src, {}, true);
            } catch (e) {
                caught = e;
            }
            expect(caught).toBeInstanceOf(NameError);
            expect(caught.toString()).toContain("<macro f>");
            // the name and macro-expansion frames point at the quoted
            // name itself, not the whole macro(...) call
            const begin = src.indexOf("missing_name");
            const frames: any[] = [];
            for (let n = caught.traceback; n; n = n.next)
                if (n.value.leaf) frames.push(n.value);
            expect(frames[0].name).toBe("name");
            expect(frames[0].location.begin).toBe(begin);
            expect(frames[0].location.end).toBe(begin + "missing_name".length);
            expect(frames[1].location.begin).toBe(begin);
            expect(frames[1].location.end).toBe(begin + "missing_name".length);
            // macro is an ordinary parameter now (its argument location
            // comes from doargs), so splat/computed calls work too
            expect(vm.evalStr("let x = 5; macro(...[`x])")).toBe(5);
            // a computed string holding the name still expands in caller
            expect(
                vm.evalStr(
                    'let x = 5; let n = "x"; let f = fn() macro n end; f()',
                ),
            ).toBe(5);
        });
    });
    testTest(test, "error carries a macro frame", (vm) => {
        let caught: any;
        try {
            vm.evalStr("expand missing_name", { expand: makeExpand() }, true);
        } catch (e) {
            caught = e;
        }
        expect(caught).toBeInstanceOf(NameError);
        expect(caught.toString()).toContain("<macro expand>");
    });
    testTest(test, "interrupting input attributes the error to input", (vm) => {
        vm.inputhook = function* () {
            throw new KeyboardInterrupt();
        };
        let caught: any;
        try {
            vm.evalStr('input "foo"', {}, true);
        } catch (e) {
            caught = e;
        }
        expect(caught).toBeInstanceOf(KeyboardInterrupt);
        const frames: any[] = [];
        for (let n = caught.traceback; n; n = n.next)
            if (n.value.leaf) frames.push(n.value);
        // the innermost frame is the input call itself, not the
        // enclosing sequence form
        expect(frames[0].name).toBe("input");
        expect(frames[0].kind).toBe(StackEntryKind.FUNCTION);
        expect(frames[0].location.begin).toBe(0);
        expect(frames[0].location.end).toBe('input "foo"'.length);
    });
});

describe("try-catch", () => {
    const classes = { NameError, TypeError: BTypeError };
    testTest(test, "handled error abandons the rest of the try body", (vm) => {
        expect(
            vm.evalStr(
                "try (print 1; missing_name; print 2) catch e = NameError do (print 3; 99) end end",
                classes,
            ),
        ).toBe(99);
        expect(vm.out).toEqual(["1", "3"]);
    });
    testTest(test, "handler block's value is the try's value", (vm) => {
        expect(
            vm.evalStr(
                "try missing_name catch e = NameError do 42 end end",
                classes,
            ),
        ).toBe(42);
    });
    testTest(test, "resume with a value", (vm) => {
        expect(
            vm.evalStr(
                "try (missing_name + 1) catch e = NameError do print(e.offense.0); resume(10) end end",
                classes,
            ),
        ).toBe(11);
        expect(vm.out).toEqual(["missing_name"]);
    });
    testTest(test, "resume with no argument resumes with null", (vm) => {
        expect(
            vm.evalStr(
                "try missing_name catch e = NameError do resume() end end",
                classes,
            ),
        ).toBe(null);
    });
    testTest(test, "resume can be accessed in nested scopes", (vm) => {
        expect(
            vm.evalStr(
                "try missing_name catch e = NameError do (fn() resume(8) end)() end end",
                classes,
            ),
        ).toBe(8);
    });
    testTest(test, "can resume an error inside a function", (vm) => {
        expect(
            vm.evalStr(
                "let f = fn() missing_name + 4 end; try f() catch e = NameError do resume(3) end end",
                classes,
            ),
        ).toBe(7);
    });
    testTest(test, "error is bound to the name in the catch clause", (vm) => {
        const caught = vm.evalStr(
            "let caught = (); try missing_name catch e = NameError do caught = e end end; caught",
            classes,
        );
        expect(caught).toBeInstanceOf(NameError);
        expect(caught.message).toBe("backolon.variable.nonexistent");
        expect(caught.offense).toEqual(["missing_name"]);
    });
    testTest(test, "no name still selects by class", (vm) => {
        expect(
            vm.evalStr(
                "try missing_name catch NameError do 42 end end",
                classes,
            ),
        ).toBe(42);
    });
    testTest(test, "tried in source order", (vm) => {
        expect(
            vm.evalStr(
                "try missing_name catch e = TypeError do 1 end catch e = NameError do 2 end end",
                classes,
            ),
        ).toBe(2);
    });
    testTest(test, "no catch", (vm) => {
        expectEvalError(
            vm,
            "try missing_name catch e = TypeError do 1 end end",
            "backolon.variable.nonexistent",
            classes,
        );
    });
    testTest(test, "nested", (vm) => {
        // The handler block runs at the error site first (so 5 is printed
        // before the inner finally's 3); only when it finishes does the
        // operation unwind, running the inner finally on the way out.
        expect(
            vm.evalStr(
                "try (try (missing_name; print 1) catch e = TypeError do print 2 end finally print 3 end; print 4) catch e = NameError do (print 5; 7) end end",
                classes,
            ),
        ).toBe(7);
        expect(vm.out).toEqual(["5", "3"]);
    });
    testTest(
        test,
        "else runs only on success and finally runs when handled",
        (vm) => {
            expect(
                vm.evalStr(
                    "try 1 catch e = NameError do 2 end else 3 end",
                    classes,
                ),
            ).toBe(3);
            expect(
                vm.evalStr(
                    "try missing_name catch e = NameError do 2 end else 3 finally print 9 end",
                    classes,
                ),
            ).toBe(2);
            expect(vm.out).toEqual(["9"]);
        },
    );
    testTest(test, "invaid guard", (vm) => {
        expectEvalError(
            vm,
            "try 1 catch e = 42 do 2 end end",
            "backolon.trycatch.invalid_guard",
        );
    });
    testTest(
        test,
        "with handler does not get run after the with block",
        (vm) => {
            expect(
                vm.evalStr(
                    [
                        "let log = []",
                        "let m = [__enter__: fn() 1, __exit__: fn(e) do log += [e]; true end]",
                        "let g",
                        "with m do g = gen(fn() do yield 1; missing_name end)() end",
                        "g.__next__()",
                        "let caught = try g.__next__() catch e = NameError do 99 end end",
                        "[caught, #log, log.0]",
                    ].join("\n"),
                    classes,
                ),
            ).toEqual([99, 1, null]);
            // Suppression inside the block still works.
            expect(
                vm.evalStr(
                    [
                        "let log2 = []",
                        "let m2 = [__enter__: fn() 1, __exit__: fn(e) do log2 += [e]; true end]",
                        "with m2 do missing_name end",
                    ].join("\n"),
                    classes,
                ),
            ).toBe(true);
        },
    );
    testTest(test, "resume un-resumable error", (vm) => {
        const boom = new Builtin(() => {
            throw new NameError("backolon.variable.nonexistent", ["zzz"]);
        }, ARGUMENTS_SIG);
        expectEvalError(
            vm,
            "try boom() catch e = NameError do resume(1) end end",
            "backolon.trycatch.resume_without_site",
            {
                ...classes,
                boom,
            },
        );
    });
});

describe("conditionals", () => {
    testTest(test, "if true and if false", (vm) => {
        expectEval(vm, "if true then 'foo' else 'bar' end", "foo", []);
        expectEval(vm, "if false then 'foo' else 'bar' end", "bar", []);
    });
    testTest(test, "if side effects", (vm) => {
        expectEval(vm, "if true then print 1 else print 2 end", undefined, [
            "1",
        ]);
        expectEval(vm, "if false then print 1 else print 2 end", undefined, [
            "2",
        ]);
    });
    testTest(test, "inline torture test", (vm) => {
        expectEval(vm, "0?1:2?3:4", 3, []);
        expectEval(vm, "1?2?3:4:5", 3, []);
        expectEval(vm, "let x = 1?2:3; x", 2, []);
    });
});
describe("operators", () => {
    testTest(test, "add", (vm) => {
        expectEval(vm, "1 + 2", 3, []);
        expectEval(
            vm,
            "1000000000000000000000000000000 + 1",
            1000000000000000000000000000001n,
            [],
        );
        expectEval(vm, "'hello' + 'world'", "helloworld", []);
        expectEval(vm, "'hello' + ', ' + 'world' + '!'", "hello, world!", []);
    });
    testTest(test, "add with wrong types errors", (vm) => {
        expectEvalError(
            vm,
            "'hello' + 1",
            "backolon.operator.binary.incompatible_types",
        );
    });
    testTest(test, "sub", (vm) => {
        expectEval(vm, "1 - 2", -1, []);
        expectEval(vm, "-0.8 - 8", -8.8, []);
    });
    testTest(test, "works with assignment", (vm) => {
        expectEval(vm, "let x = 1 + 2; x", 3, []);
    });
});
describe("collections", () => {
    testTest(test, "empty collections", (vm) => {
        expectEval(vm, "[]", [], []);
    });
    testTest(test, "list literals are arrays", (vm) => {
        expectEval(vm, "[1]", [1], []);
        expectEval(vm, "[1, 2]", [1, 2], []);
        expectEval(
            vm,
            "[[1, 2], [3, 4]]",
            [
                [1, 2],
                [3, 4],
            ],
            [],
        );
    });
    testTest(test, "map literals are objects", (vm) => {
        expectEval(vm, "[1: 2]", { "1": 2 }, []);
        expectEval(vm, "[1: 2, 3: 4]", { "1": 2, "3": 4 }, []);
    });
    testTest(test, "symbol keys in map literals", (vm) => {
        expectEval(vm, "dir [foo: 1]", ["foo"], []);
        expectEval(vm, "dir [:foo: 1]", [Symbol.for("foo")], []);
        expectEval(vm, "dir [(:foo): 1]", [Symbol.for("foo")], []);
        expectEval(vm, "[:foo: 1].(:foo)", 1, []);
        expectEval(vm, "repr [:foo: 1]", "[:foo: 1]", []);
        expectEval(vm, "repr [::foo: 1]", "[::foo: 1]", []);
        // Each ::foo is a fresh symbol, unlike the interned :foo.
        expectEval(
            vm,
            "let a = [::foo: 1]; let b = [::foo: 1]; (dir a).0 == (dir b).0",
            false,
            [],
        );
        expectEval(vm, "repr (%[:foo: 1])", "%[:foo: 1]", []);
    });
    testTest(test, "computed keys in map literals", (vm) => {
        // Only a bare name is a static key; it is not evaluated, so an
        // unbound name still keys by itself. Everything else is computed.
        expectEval(vm, "dir [unbound_name: 2]", ["unbound_name"], []);
        expectEval(vm, "dir [`foo: 2]", ["foo"], []);
        expectEval(vm, "dir [6: 2]", ["6"], []);
        expectEval(vm, "dir [(1 + 1): 2]", ["2"], []);
        expectEval(vm, 'repr [("a" + "b"): 2]', "[ab: 2]", []);
        expectEval(vm, "let k = :foo; dir [(k): 2]", [Symbol.for("foo")], []);
        expectEval(vm, 'let k = "bar"; repr [(k): 2]', "[bar: 2]", []);
        expectEval(vm, "let foo = 5; repr [`foo:]", "[foo: 5]", []);
        expectEval(vm, "repr [`(:foo):]", "[:foo: :foo]", []);
        // A computed key that is neither string nor symbol is __str__ified:
        // numbers and booleans by their digits/word, an object by its own
        // __str__, not Javascript's [object Object].
        expectEval(vm, "dir [(true): 2]", ["true"], []);
        expectEval(vm, "dir [(()): 2]", ["null"], []);
        expectEval(
            vm,
            'let o = [__str__: fn() "K" end]; dir [(o): 2]',
            ["K"],
            [],
        );
        expectEval(
            vm,
            'let o = [__str__: fn() "K" end]; repr [`(o):]',
            "[K: K]",
            [],
        );
        // An option form is computed too, so it is only valid where an
        // option is.
        expectEvalError(vm, "dir [.foo: 1]", "backolon.call.no_such_option");
    });
    testTest(test, "symbol and computed keys destructure", (vm) => {
        expectEval(vm, "let [:foo: x] = [:foo: 7]; x", 7, []);
        expectEval(vm, "let k = :foo; let [(k): x] = [:foo: 7]; x", 7, []);
        expectEval(
            vm,
            'let o = [__str__: fn() "K" end]; let [(o): x] = [K: 7]; x',
            7,
            [],
        );
    });
    testTest(test, "symbol and computed keyword arguments", (vm) => {
        expectEval(
            vm,
            "let f = fn(...:kw) kw end; repr (f(:foo: 1))",
            "[:foo: 1]",
            [],
        );
        expectEval(vm, "let f = fn(foo) foo end; f((`foo): 4)", 4, []);
        // A computed key is __str__ified before it claims a parameter.
        expectEval(
            vm,
            'let f = fn(foo) foo end; let o = [__str__: fn() "foo" end]; f((o): 3)',
            3,
            [],
        );
        expectEval(
            vm,
            'let f = fn(...:kw) dir kw end; let o = [__str__: fn() "K" end]; let m = %[:]; m.(o) = 1; f(...:m)',
            ["K"],
            [],
        );
    });
    testTest(test, "collections with dynamic values", (vm) => {
        expectEval(vm, "let x = 4; [x, x + 1, x + 2]", [4, 5, 6], []);
    });
    testTest(test, "self-referential collections", (vm) => {
        expectEval(vm, "let x = [0]; x.(0) = x; print x", undefined, [
            "#0=[#0#]",
        ]);
    });
    testTest(test, "indexing lists", (vm) => {
        expectEval(vm, "[1, 2, 3].(2)", 3, []);
        expectEval(vm, "[[1, 2], [3, 4]].(1).(1)", 4, []);
        expectEval(vm, "let x = 1; [x, x + 1, x + 2].(x)", 2, []);
    });
    testTest(test, "indexing maps", (vm) => {
        expectEval(vm, "[1: 2, 3: 4].(3)", 4, []);
        expectEval(vm, "[1: 2, 3: 4].(4)", undefined, []);
    });
    testTest(test, "assigning to list indices", (vm) => {
        expectEval(vm, "let x = [1, 2, 3]; x.(1) = 42; x", [1, 42, 3], []);
        expectEval(vm, "let x = [1, 2, 3]; x.(1) = x.(2); x", [1, 3, 3], []);
    });
    testTest(test, "getting length", (vm) => {
        expectEval(vm, "let x = [1, 2, 3]; #x", 3, []);
        // must use Map since object has no length
        expectEval(vm, "let x = %[1: 2, 2: 3, 3: 4]; #x", 3, []);
        expectEval(vm, "let x = 'hello'; #x", 5, []);
    });
    testTest(test, "mixed list and map items are an error", (vm) => {
        expectEvalError(vm, "[1, 2, 3: 4]", "backolon.eval.mixed_list_and_map");
    });
    testTest(test, "missing attribute is AttributeError, catchable", (vm) => {
        expect(
            evalIn(
                vm,
                "let m = [a: 1]\ntry\n    m.b\ncatch AttributeError\n    42\nend",
            ),
        ).toBe(42);
        expect(() => evalIn(vm, "let m = [a: 1]\nm.b")).toThrow(AttributeError);
    });

    testTest(test, "missing map key is KeyError", (vm) => {
        expect(() => evalIn(vm, 'let m = %[a: 1]\nm.("b")')).toThrow(KeyError);
        expect(evalIn(vm, 'let m = %[a: 1]\nm.("a")')).toBe(1);
    });

    testTest(test, "out-of-range index is IndexError", (vm) => {
        expect(() => evalIn(vm, "[1, 2].5")).toThrow(IndexError);
        expect(() => evalIn(vm, '"ab".5')).toThrow(IndexError);
        expect(evalIn(vm, "[1, 2].1")).toBe(2);
    });
});
describe("string interpolation", () => {
    testTest(test, "string into string", (vm) => {
        expectEval(vm, "let x = 'world'; \"hello \\(x)!\"", "hello world!", []);
    });
    testTest(test, "non-string into string", (vm) => {
        expectEval(vm, 'let x = 123 + 456; "hello \\(x)!"', "hello 579!", []);
    });
    testTest(
        test,
        "interpolated values print as values, not as written",
        (vm) => {
            expectEval(
                vm,
                'let x = 0x12323; "hello \\(x)!"',
                "hello 74531!",
                [],
            );
        },
    );
});
describe("homoiconicity", () => {
    describe("quoting", () => {
        testTest(test, "quote of block", (vm) => {
            expect(vm.evalStr("`(ok bye)")).toBeInstanceOf(Block);
        });
        testTest(
            test,
            "quote of thing that already evaluates to itself",
            (vm) => {
                expectEval(vm, "`1", 1, []);
                expectEval(vm, "`TRUE", true, []);
                expectEval(vm, '`"hi"', "hi", []);
                expectEval(vm, "`'hi'", "hi", []);
            },
        );
        testTest(test, "double quoting", (vm) => {
            expect(vm.evalStr("``(ok)")).toBeInstanceOf(Block);
        });
        testTest(test, "quoting name", (vm) => {
            expectEval(vm, "`name", "name", []);
        });
        testTest(test, "quoting string with interpolation", (vm) => {
            expect(vm.evalStr('`"hi \\(123 + 456)"')).toBeInstanceOf(Block);
        });
    });
    describe("templating", () => {
        testTest(test, "interpolation into blocks", (vm) => {
            const y = vm.evalStr("let x = print; let y = {$x 2}; y(); y");
            expect(y).toBeInstanceOf(Block);
            expect(vm.out).toEqual(["2"]);
        });
        testTest(test, "multi-level templating", (vm) => {
            expectEval(
                vm,
                "let x = 1; print {print $x, {print $y, 2}}",
                undefined,
                ["(print(1, {print($y, 2)}))"],
            );
        });
        testTest(test, "splicing a block into a template", (vm) => {
            const outer = vm.evalStr("let inner = {print 9}; {$.inner}");
            expect(outer).toBeInstanceOf(Block);
            expect(String(outer)).toBe("(print(9))");
        });
        testTest(test, "splicing a list into a call's arguments", (vm) => {
            const t = vm.evalStr("let xs = [1, 2, 'foo']; {print $.xs}");
            expect(String(t)).toBe('(print(1, 2, "foo"))');
        });
        testTest(test, "too many quotes error", (vm) => {
            expectEvalError(
                vm,
                "{{{$$$$x}}}",
                "backolon.eval.quasiquote.too_many_unquotes",
            );
        });
    });
    describe("eval", () => {
        testTest(test, "simple eval in original environment", (vm) => {
            expectEval(vm, "let x = `(print 1); x()", undefined, ["1"]);
        });
        testTest(test, "eval in constructed environment using blocks", (vm) => {
            expectEval(
                vm,
                "let x = `(say 1); x [say: fn(x) print x, x end]",
                undefined,
                ["1 1"],
            );
        });
    });
    testTest(test, "implicit keys", (vm) => {
        expectEval(vm, "let x = 1; let y = 2; [`x:, `y:]", { x: 1, y: 2 }, []);
    });
});
describe("pipes", () => {
    testTest(test, "normal pipe", (vm) => {
        expectEval(vm, "5 |> print it", undefined, ["5"]);
    });
    testTest(test, "normal pipes chain, left to right", (vm) => {
        expectEval(vm, "let d = fn(x) x * 2 end; 3 |> d it |> d it", 12, []);
    });
    testTest(test, "filter pipe", (vm) => {
        expectEval(vm, "[1, 2, 3, 4] |?> it % 2 == 0", [2, 4], []);
        expectEval(vm, "'abc' |?> it != \"b\"", "ac", []);
    });
    testTest(test, "map pipe", (vm) => {
        expectEval(vm, "[1, 2, 3] |*> it * 10", [10, 20, 30], []);
        expectEval(vm, "%[1, 2] |*> it + 1", new Set([2, 3]), []);
    });
    testTest(test, "filter then map", (vm) => {
        expectEval(
            vm,
            "[1, 2, 3, 4] |?> it % 2 == 0 |*> it * 10",
            [20, 40],
            [],
        );
    });
    testTest(test, "reduce pipe", (vm) => {
        expectEval(vm, "[1, 2, 3] |+>[0] _ + it", 6, []);
        expectEval(vm, "[1, 2, 3] |+>[1] _ * it", 6, []);
        expectEval(vm, "[3, 4] |+>[0] _ + it * it", 25, []);
    });
    testTest(test, "reduce pipe no items", (vm) => {
        expectEval(vm, "[] |+>[42] _ + it", 42, []);
    });
    testTest(test, "pipes error", (vm) => {
        expectEvalError(vm, "5 |?> it", "backolon.eval.not_iterable");
        expectEvalError(vm, "5 |*> it", "backolon.eval.not_iterable");
        expectEvalError(vm, "5 |+>[0] _", "backolon.eval.not_iterable");
    });
});
describe.skipIf(Boolean(process.env.NO_RECURSION_STRESS))(
    "recursion stress tests with memoization",
    () => {
        const MEMOIZE =
            "let memoize = fn(f) let cache = [:]; fn(x) x in cache ? cache.(x) : (cache.(x) = f(x)) end end";
        const MEMOIZE_F = (f: (a: bigint) => bigint) => {
            const cache: Record<string, bigint> = {};
            return (a: bigint) => (cache["" + a] ??= f(a));
        };
        testTest(test, "A000142 (factorial)", (vm) => {
            const x = 100n;
            const factorial = (a: bigint): bigint =>
                a > 1 ? a * factorial(a - 1n) : 1n;
            expectEval(
                vm,
                `let factorial = fn(a) a > 1 ? a * factorial(a - 1) : 1 end; factorial ${x}`,
                factorial(x),
                [],
            );
        });
        testTest(test, "A000045 (Fibonacci sequence)", (vm) => {
            const x = 100n;
            const fibonacci = MEMOIZE_F((a) =>
                a < 2 ? a : fibonacci(a - 1n) + fibonacci(a - 2n),
            );
            expectEval(
                vm,
                `${MEMOIZE}; let fibonacci = memoize fn(a) a < 2 ? a : fibonacci(a - 1) + fibonacci(a - 2) end; fibonacci ${x}`,
                fibonacci(x),
                [],
            );
        });
        testTest(test, "A005185 (Hofstadter 'Q' sequence)", (vm) => {
            const x = 80n;
            const q = MEMOIZE_F((a) =>
                a < 3 ? 1n : q(a - q(a - 1n)) + q(a - q(a - 2n)),
            );
            expectEval(
                vm,
                `${MEMOIZE}; let q = memoize fn(a) a < 3 ? 1 : q(a - q(a - 1)) + q(a - q(a - 2)) end; q ${x}`,
                Number(q(x)),
                [],
            );
        });
        testTest(test, "A063510", (vm) => {
            const x = 65536;
            const A063510 = (a: number): number =>
                a < 2 ? 1 : 1 + A063510((a ** 0.5) | 0);
            expectEval(
                vm,
                "let f = fn(a) a < 2 ? 1 : f((a ** .5) | 0) + 1 end; f 65536",
                A063510(x),
                [],
            );
        });
        testTest(test, "list building via splat", (vm) => {
            const x = 8;
            expectEval(
                vm,
                `let f = fn(a, n) n > 0 ? f(a, n - 1) + f(a, n - 1) : [a] end; f 1, ${x}`,
                new Array(2 ** x).fill(1),
                [],
            );
        });
    },
);

describe("references", () => {
    const TWO_ARGS_SIG: Signature<["a", "b"], never, [], never> = {
        byName: { a: { kind: "normal" }, b: { kind: "normal" } },
        head: ["a", "b"],
        tail: [],
    };
    const indexingBuiltin = () =>
        new Builtin(
            (_ctx: any, arr: any, i: any) => new ItemRef(arr, i),
            TWO_ARGS_SIG,
        );

    testTest(test, "assigning to a name writes it", (vm) => {
        expectEval(vm, "x = 5\nx", 5, [], { x: 1 });
    });
    testTest(
        test,
        "assigning through an indexing writes the container",
        (vm) => {
            const arr = [1, 2, 3];
            expectEval(vm, "arr.(0) = 99\narr.(0)", 99, [], { arr });
            expect(arr).toEqual([99, 2, 3]);
            const obj: Record<string, any> = { y: 0 };
            expectEval(vm, "obj.y = 3\nobj.y", 3, [], { obj });
            expect(obj.y).toBe(3);
        },
    );
    testTest(test, "parentheses forward the reference", (vm) => {
        expectEval(vm, "(x) = 5\nx", 5, [], { x: 1 });
    });
    testTest(test, "assign_rev puts the value on the left", (vm) => {
        expectEval(vm, "42 -> x\nx", 42, [], { x: 0 });
    });
    testTest(test, "old-assignment evaluates to the old value", (vm) => {
        expectEval(vm, "[x <- 5, x]", [1, 5], [], { x: 1 });
        const obj: Record<string, any> = { y: 0 };
        expectEval(vm, "[obj.y <- 3, obj.y]", [0, 3], [], { obj });
        expect(obj.y).toBe(3);
        // the old value is captured before the right side runs
        expectEval(vm, "[x <- (x = 5), x]", [1, 5], [], { x: 1 });
    });
    testTest(
        test,
        "old-assignment into a pattern evaluates to the old shape",
        (vm) => {
            // the swap idiom: old values in the pattern's shape, then swapped
            expectEval(vm, "[[a, b] <- [b, a], a, b]", [[1, 2], 2, 1], [], {
                a: 1,
                b: 2,
            });
            expectEval(
                vm,
                "[[x: a, y: b] <- [x: 10, y: 20], a, b]",
                [{ x: 1, y: 2 }, 10, 20],
                [],
                { a: 1, b: 2 },
            );
            expectEval(
                vm,
                "[[a, [b, c]] <- [7, [8, 9]], a, b, c]",
                [[1, [2, 3]], 7, 8, 9],
                [],
                { a: 1, b: 2, c: 3 },
            );
        },
    );
    testTest(test, "old-assignment evaluates the target only once", (vm) => {
        const tick = mockBuiltin();
        const arr = [10, 20];
        expect(
            vm.evalStr("[arr.(tick()) <- 99, arr]", { arr, tick: tick.fn }),
        ).toEqual([20, [10, 99]]);
        expect(tick.count).toBe(1);
        const tick2 = mockBuiltin();
        const arr2 = [10, 20];
        expect(
            vm.evalStr("[[arr2.(tick()), b] <- [99, 2], arr2, b]", {
                arr2,
                b: 0,
                tick: tick2.fn,
            }),
        ).toEqual([[20, 0], [10, 99], 2]);
        expect(tick2.count).toBe(1);
    });
    testTest(test, "compound assignment on a name", (vm) => {
        expectEval(vm, "x += 5\nx", 15, [], { x: 10 });
    });
    testTest(test, "logical assignment short-circuits", (vm) => {
        const tick = mockBuiltin();
        expect(
            vm.evalStr("flag &&= tick()", { flag: false, tick: tick.fn }),
        ).toBeFalse();
        expect(tick.count).toBe(0);
        expect(
            vm.evalStr("flag ||= tick()", { flag: false, tick: tick.fn }),
        ).toBe(1);
        expect(tick.count).toBe(1);
        expect(
            vm.evalStr("flag and= tick()", { flag: true, tick: tick.fn }),
        ).toBe(2);
        expect(tick.count).toBe(2);
        expect(
            vm.evalStr("flag or= tick()", { flag: true, tick: tick.fn }),
        ).toBeTrue();
        expect(tick.count).toBe(2);
    });
    testTest(test, "can assign through a ref returned by a call", (vm) => {
        const arr = [1, 2, 3];
        const at = indexingBuiltin();
        expectEval(vm, "at(arr, 0) = 99", 99, [], { arr, at });
        expect(arr[0]).toBe(99);
        // the call's result is the reference itself, a value: reading it
        // takes an explicit deref
        expectEval(vm, "*at(arr, 0)", 99, [], { arr, at });
    });
    testTest(test, "can be stored and passed around", (vm) => {
        // (the ; separators matter: a line starting with * would otherwise
        // continue the previous line's expression as a multiplication, as
        // with any binary operator)
        expectEval(vm, "let r = &x; *r = 5; x", 5, [], { x: 1 });
        expectEval(vm, "let s = &y; *s", 2, [], { y: 2 });
        const arr = [1, 2];
        expect(vm.evalStr("let t = &arr.(0); *t = 7; arr.(0)", { arr })).toBe(
            7,
        );
    });
    describe("errors", () => {
        testTest(test, "dereferencing a non-referencer", (vm) => {
            expectEvalError(vm, "*5", "backolon.operator.unary.wrong_type");
        });
        testTest(test, "taking the reference of a non-target", (vm) => {
            expectEvalError(vm, "&5", "backolon.variable.invalid_assignment");
        });
        testTest(test, "call returning non-ref is not assignable", (vm) => {
            const plain = new Builtin(() => 42, NO_ARGS_SIG);
            expectEvalError(
                vm,
                "plain() = 1",
                "backolon.variable.invalid_assignment",
                { plain },
            );
        });
    });
    testTest(test, "__set__ receives the value form unevaluated", (vm) => {
        class TestRef extends Ref {
            hasThis = false;
            this_ = undefined;
            form: any = null;
            stored: any = null;
            *get(_ctx: any): TaskGen<any> {
                return this.stored;
            }
            *set(_ctx: any, value: any): TaskGen<void> {
                this.stored = value;
            }
            override *assign(_ctx: any, form: any): TaskGen<any> {
                this.form = form;
                return null;
            }
        }
        const deferred = new TestRef();
        const slot = new Builtin(() => deferred, NO_ARGS_SIG);
        const tick = mockBuiltin();
        vm.evalStr("slot() = tick()", { slot, tick: tick.fn });
        expect(tick.count).toBe(0);
        expect(deferred.form).not.toBeNull();
        // a plain name assignment through the same machinery evaluates once
        vm.evalStr("x = tick()", { x: 0, tick: tick.fn });
        expect(tick.count).toBe(1);
    });
});

describe("member access", () => {
    testTest(
        test,
        "attributes and items are the same for plain objects",
        (vm) => {
            expectEval(vm, "let o = [x: 5]; o.x", 5, []);
            expectEval(vm, 'let o = [x: 5]; o.("x")', 5, []);
            expectEval(vm, 'let o = []; o.y = 6; o.("y")', 6, []);
            expectEval(vm, 'let o = []; o.("z") = 7; o.z', 7, []);
        },
    );
    testTest(test, "numeric members are items", (vm) => {
        expectEval(vm, "let a = [10, 20, 30]; a.0", 10, []);
        expectEval(vm, "let a = [10, 20, 30]; a.0 + a.(1)", 30, []);
        expectEval(vm, "let a = [[1, 2], [3, 4]]; a.1.0", 3, []);
        expectEval(vm, "let a = [10, 20, 30]; a.0 = 99; a.0", 99, []);
        expectEval(vm, "let a = [1, 2]; a.0 += 10; a.0", 11, []);
    });
    testTest(
        test,
        "map items are entries, attributes are not entries",
        (vm) => {
            expectEval(vm, 'let m = %[get: 42]; m.("get")', 42, []);
            expectEval(vm, "let m = %[get: 42]; m.size", 1, []);
            expect(() => evalIn(vm, 'let m = %[get: 42]; m.("size")')).toThrow(
                "backolon.eval.no_key",
            );
            expectEval(vm, 'let m = %[]; m.("k") = 7; m.("k")', 7, []);
        },
    );
    testTest(test, "__getattr__ fallback", (vm) => {
        expectEval(
            vm,
            "let o = []; o.__getattr__ = fn(name) name end; o.whatever",
            "whatever",
            [],
        );
        expectEvalError(
            vm,
            "let o = []; o.missing",
            "backolon.eval.no_attribute",
        );
    });
    testTest(test, "attribute binds this, item doesn't", (vm) => {
        expectEval(vm, "let o = [x: 5, getx: fn() @x]; o.getx()", 5, []);
        expectEvalError(
            vm,
            'let o = [x: 5, getx: fn() @x]; o.("getx")()',
            "backolon.eval.no_this",
        );
    });
    testTest(test, "a module's members are its bindings", (vm) => {
        const mod = new Module([], new URL("test:///mod.bk"), null);
        mod.bindings.set("foo", 42);
        mod.export(["foo"]);
        expectEval(vm, "m.foo", 42, [], { m: mod });
        expect(vm.evalStr('m.("foo")', { m: mod })).toBe(42);
        expectEval(vm, "let [foo: v] = m; v", 42, [], { m: mod });
        vm.evalStr("m.bar = 7", { m: mod });
        expect(mod.bindings.get("bar")).toBe(7);
        expectEvalError(vm, "m.missing", "backolon.eval.no_attribute", {
            m: mod,
        });
    });
});

describe("cascades", () => {
    testTest(test, "always returns the left side unconditionally", (vm) => {
        expectEval(vm, "let o = [x: 1]; o..x = 5; o.x", 5, []);
        expectEval(
            vm,
            "let o = [n: 0, inc: fn() @n = @n + 1 end]; o..inc()..inc(); o.n",
            2,
            [],
        );
        // a bare member section's value is discarded, not returned
        expectEval(vm, "let o = [x: 1]; o..x", { x: 1 }, []);
    });
    testTest(test, "chained, computed and indexed sections", (vm) => {
        expectEval(vm, "let o = [a: [b: 1]]; o..a.b = 7; o.a.b", 7, []);
        expectEval(vm, "let o = [x: 1]; o..('x') = 9; o.x", 9, []);
        expectEval(vm, "let a = [10, 20]; a..(0) = 99; a.(0)", 99, []);
        expectEval(vm, "let o = [x: 1]; o..x += 10; o.x", 11, []);
    });
    testTest(test, "null cascade", (vm) => {
        expect(vm.evalStr("a?..x = 1", { a: null })).toBeNull();
        expect(vm.evalStr("a?..x = 1", { a: undefined })).toBeUndefined();
        const obj: Record<string, any> = { x: 0 };
        const result = vm.evalStr("a?..x = 1 ..y = 2", { a: obj });
        expect(result).toBe(obj);
        expect(obj).toEqual({ x: 1, y: 2 });
    });
});

describe("null chaining", () => {
    testTest(test, "short-circuits on null and undefined", (vm) => {
        expect(vm.evalStr("a?.b", { a: null })).toBeNull();
        expect(vm.evalStr("a?.b.c.d", { a: null })).toBeNull();
        expect(vm.evalStr("a?.b", { a: undefined })).toBeUndefined();
    });
    testTest(test, "short-circuits mid-chain", (vm) => {
        expect(vm.evalStr("a.b?.c.d", { a: { b: null } })).toBeNull();
    });
    testTest(test, "acts normally when everything exists", (vm) => {
        expectEval(vm, "a?.b.c", 9, [], { a: { b: { c: 9 } } });
        const obj: Record<string, any> = { b: 0 };
        expectEval(vm, "a?.b = 7\na.b", 7, [], { a: obj });
        expect(obj.b).toBe(7);
    });
    testTest(
        test,
        "assigning to a short-circuited chain skips the rhs",
        (vm) => {
            const tick = mockBuiltin();
            expect(
                vm.evalStr("a?.b = tick()", { a: null, tick: tick.fn }),
            ).toBeInstanceOf(None);
            expect(tick.count).toBe(0);
        },
    );
    describe("None", () => {
        test("instanceof", () => {
            expect(new None(null) instanceof Ref).toBeTrue();
            expect(new ItemRef({ x: 1 }, "x") instanceof None).toBeFalse();
        });
        testTest(test, "can be held and used directly", (vm) => {
            expect(vm.evalStr("let r = &(a?.b); *r", { a: null })).toBeNull();
            const tick = mockBuiltin();
            expect(
                vm.evalStr("let r = &(a?.b); *r = tick(); *r", {
                    a: null,
                    tick: tick.fn,
                }),
            ).toBeNull();
            expect(tick.count).toBe(0);
        });
        testTest(test, "call skips", (vm) => {
            const tick = mockBuiltin();
            expect(
                vm.evalStr("a?.b(tick()).c.d", { a: null, tick: tick.fn }),
            ).toBeNull();
            expect(tick.count).toBe(0);
        });
    });
});

describe("compound assignment", () => {
    testTest(
        test,
        "an in-place method can return NotImplemented and overrides the normal op",
        (vm) => {
            const obj: any = {
                __iadd__: new Builtin(() => NotImplemented, ONE_ARG_SIG),
                __add__: new Builtin(() => "add-result", ONE_ARG_SIG),
            };
            expectEval(vm, "x += 1", NotImplemented, [], { x: obj });
        },
    );
    testTest(test, "evaluates an indexing target once", (vm) => {
        const arr = [10, 20, 30];
        const pick = mockBuiltin();
        const pickKey = new Builtin(() => {
            pick.count++;
            return 1;
        }, NO_ARGS_SIG);
        expect(
            vm.evalStr("arr.(pick()) += 5\narr", {
                arr,
                pick: pickKey,
            }),
        ).toEqual([10, 25, 30]);
        expect(pick.count).toBe(1);
    });
    testTest(
        test,
        "evaluates the right side once when an i-method exists",
        (vm) => {
            const arr = [
                10,
                {
                    __iadd__: new Builtin(
                        (_ctx: any, other: any) => `iadd:${other}`,
                        ONE_ARG_SIG,
                    ),
                    __add__: new Builtin(
                        () => expect.unreachable(),
                        ONE_ARG_SIG,
                    ),
                },
                30,
            ] as any[];
            const pick = mockBuiltin();
            expect(vm.evalStr("arr.1 += pick()", { arr, pick: pick.fn })).toBe(
                "iadd:1",
            );
            expect(arr).toEqual([10, "iadd:1", 30]);
            expect(pick.count).toBe(1);
        },
    );
    testTest(test, "result is still the result of the operation", (vm) => {
        class Box {
            constructor(readonly v: number) {}
            __iadd__ = new Builtin(
                (_ctx: any, other: any) => new Box(box.v + other),
                ONE_ARG_SIG,
            );
        }
        const box: any = new Box(10);
        expectEval(vm, "x += 5; x.v", 15, [], { x: box });
    });
    testTest(test, "can mutate", (vm) => {
        const items = [1, 2];
        const list: any = { items };
        list.__iadd__ = new Builtin((_ctx: any, other: any) => {
            items.push(other);
            return list;
        }, ONE_ARG_SIG);
        vm.evalStr("x += 3", { x: list });
        expect(items).toEqual([1, 2, 3]);
    });
});

describe("signature resolution", () => {
    testTest(
        test,
        "layers of __call__ reduce to the bottom implementation's signature",
        (vm) => {
            const inner: any = {
                __call__: new Builtin(
                    (_ctx: any, x: any) => x + 1,
                    ONE_ARG_SIG,
                ),
            };
            const outer: any = { __call__: inner };
            expectEval(vm, "f(41)", 42, [], { f: outer });
        },
    );
    testTest(
        test,
        "a __call__ chain that never bottoms out has no signature",
        (vm) => {
            const obj: any = { __call__: null };
            obj.__call__ = obj;
            expectEvalError(vm, "f()", "backolon.call.implemented_by_self", {
                f: obj,
            });
        },
    );
});

describe("destructuring", () => {
    testTest(test, "let with a list pattern", (vm) => {
        expectEval(vm, "let [a, b] = [1, 2]\nb", 2, []);
    });
    testTest(test, "let with a map pattern", (vm) => {
        expectEval(vm, "let [x: v] = [x: 42]\nv", 42, []);
    });
    testTest(test, "nested patterns", (vm) => {
        expectEval(vm, "let [[a], [k: b]] = [[1], [k: 2]]\nb", 2, []);
    });
    testTest(test, "bare let binding", (vm) => {
        expectEval(vm, "let x\nx", null, []);
    });
    testTest(test, "swap", (vm) => {
        expectEval(vm, "[a, b] = [b, a]\na", 2, [], { a: 1, b: 2 });
    });
    testTest(test, "mixed destructuring and declaration", (vm) => {
        const arr = [0, 0];
        expectEval(vm, "let [arr.(1), y] = [7, 8]\ny", 8, [], { arr });
        expect(arr).toEqual([0, 7]);
    });
    testTest(test, "member shorthand pattern and value", (vm) => {
        const foo = { bar: 0 };
        expectEval(vm, "let [`foo.bar:] = [bar: 9]\nfoo.bar", 9, [], {
            foo,
        });
        expectEval(vm, "[`foo.bar:]", { bar: 9 }, [], { foo });
        // old-assignment captures the shorthand target too
        expectEval(
            vm,
            "let old = [`foo.bar:] <- [bar: 1]\n[old, foo.bar]",
            [{ bar: 9 }, 1],
            [],
            { foo },
        );
    });
    describe("errors", () => {
        testTest(test, "destructure non-list into list pattern", (vm) => {
            expectEvalError(
                vm,
                "let [a] = 5",
                "backolon.variable.destructure_mismatch",
            );
        });
        testTest(test, "assignment destructuring to undefined name", (vm) => {
            expectEvalError(
                vm,
                "[nope] = [1]",
                "backolon.variable.nonexistent",
            );
        });
    });
});

describe("audit events", () => {
    testTest(test, "host property reads and writes are audited", (vm) => {
        const host: Record<string, any> = { x: 42 };
        const gets: any[] = [];
        const sets: any[] = [];
        vm.on("object_get_prop", (p) => gets.push(p));
        vm.on("object_set_prop", (p) => sets.push(p));
        expectEval(vm, "o.x", 42, [], { o: host });
        expect(gets).toEqual([["x", host]]);
        expect(vm.evalStr('o.("x")', { o: host })).toBe(42);
        expect(gets).toEqual([
            ["x", host],
            ["x", host],
        ]);
        vm.evalStr("o.y = 7", { o: host });
        vm.evalStr('o.("z") = 8', { o: host });
        expect(sets).toEqual([
            ["y", host, 7],
            ["z", host, 8],
        ]);
        expect(host).toEqual({ x: 42, y: 7, z: 8 });
    });
    testTest(test, "calling a JS function is audited", (vm) => {
        const f = (a: number, b: number) => a + b;
        const calls: any[] = [];
        vm.on("call_js_function", (p) => calls.push(p));
        expectEval(vm, "f(1, 2)", 3, [], { f });
        expect(calls).toEqual([[f, [1, 2]]]);
    });
    testTest(test, "loops report each iteration", (vm) => {
        const checks: any[] = [];
        vm.on("loop_check", (n) => checks.push(n));
        vm.evalStr("let i = 0; while i < 3 do i += 1 end");
        expect(checks).toEqual([1, 2, 3]);
        checks.length = 0;
        vm.evalStr("for x = [10, 20] do x end");
        expect(checks).toEqual([1, 2]);
    });
    testTest(test, "tail calls report each trampoline iteration", (vm) => {
        const checks: any[] = [];
        vm.on("tail_call_check", (n) => checks.push(n));
        vm.evalStr("let f = fn(n) n == 0 ? 0 : f(n - 1) end\nf(3)");
        // the initial call plus three tail iterations
        expect(checks).toEqual([1, 2, 3, 4]);
    });
    testTest(test, "audit handler can stop infinite tail recursion", (vm) => {
        vm.on("tail_call_check", (n) => {
            if (n > 10000) throw new Error("Too many tail calls");
        });
        expectEvalError(
            vm,
            "let f = fn(n) f(n + 1) end\nf(0)",
            "backolon.eval.panic",
        );
    });
    testTest(test, "audit handler can stop infinite loop", (vm) => {
        vm.on("loop_check", (n) => {
            if (n > 10000) throw new Error("Too many loops");
        });
        expectEvalError(
            vm,
            "let i = 1; while i > 0 do i += 1 end",
            "backolon.eval.panic",
        );
    });
});
describe("self-defined stdlib", () => {
    testTest(test, "range forms and laziness", (vm) => {
        expect(evalIn(vm, "[...range(4)]")).toEqual([0, 1, 2, 3]);
        expect(evalIn(vm, "[...range(1, 10, 3)]")).toEqual([1, 4, 7]);
        expect(evalIn(vm, "[...range(5, 0, -2)]")).toEqual([5, 3, 1]);
        // lazy: taking two from a huge range does not run it all
        expect(
            evalIn(
                vm,
                "let it = range(1000000000).__iter__()\n[it.__next__(), it.__next__()]",
            ),
        ).toEqual([0, 1]);
    });

    testTest(test, "enumerate and zip", (vm) => {
        expect(evalIn(vm, '[...enumerate(["a", "b"], 1)]')).toEqual([
            [1, "a"],
            [2, "b"],
        ]);
        expect(evalIn(vm, "[...zip([1, 2, 3], [4, 5])]")).toEqual([
            [1, 4],
            [2, 5],
        ]);
    });

    testTest(test, "reversed and sorted do not mutate input", (vm) => {
        expect(evalIn(vm, "reversed([1, 2, 3])")).toEqual([3, 2, 1]);
        expect(
            evalIn(vm, "let a = [3, 1, 2]\nlet b = sorted(a)\n[a, b]"),
        ).toEqual([
            [3, 1, 2],
            [1, 2, 3],
        ]);
    });

    testTest(test, "map and filter are generators", (vm) => {
        expect(evalIn(vm, "[...map(fn(x) x * 2, [1, 2])]")).toEqual([2, 4]);
        expect(evalIn(vm, "[...filter(fn(x) x > 1, [1, 2, 3])]")).toEqual([
            2, 3,
        ]);
    });

    testTest(test, "all, any, sum, min, max, abs, divmod, ord", (vm) => {
        // .all(...) parses as a call option, so bind it first
        expect(evalIn(vm, "all([1, true])")).toBeTrue();
        expect(evalIn(vm, "any([0, false, 2])")).toBeTrue();
        expect(evalIn(vm, "sum([1, 2, 3], 10)")).toBe(16);
        expect(evalIn(vm, "min([3, 1, 2])")).toBe(1);
        expect(evalIn(vm, "max([3, 1, 2])")).toBe(3);
        expect(evalIn(vm, "abs(-5)")).toBe(5);
        expect(evalIn(vm, "divmod(-7, 3)")).toEqual([-3, 2]);
        expect(evalIn(vm, "divmod(7, -3)")).toEqual([-3, -2]);
        expect(evalIn(vm, 'ord("a")')).toBe(97);
    });

    testTest(test, "stdlib functions carry docstrings", (vm) => {
        expect(evalIn(vm, "range.__doc__")).toContain(".func range(stop)");
    });
});

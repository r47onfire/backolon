import { donate, lookahead, op, parseToCST, rule } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { describe, expect, test } from "bun:test";
import {
    BackolonVM,
    Context,
    Importer,
    IndexResolver,
    Module,
    Task,
    applyGrammarPatches,
    backolonGrammar,
    makeBinaryMethod,
    makeFormFunc,
    type PatchOp,
    type TaskGen,
} from "../src";

const MAIN = new URL("test:///main.bk");
let counter = 0;

const makeVM = () => {
    const vm = new BackolonVM(new Importer(new IndexResolver(), []));
    vm.builtins = new Module([], new URL("test:///builtins.bk"), null);
    return vm;
};

/** Drive a generator that never yields a promise to completion. */
const drive = (gen: TaskGen<any>): any => {
    let step = gen.next();
    while (!step.done) step = gen.next(step.value);
    return step.value;
};

const parseWith = (grammar: any, src: string) =>
    condenseCST(parseToCST(src, MAIN, 0, "exprs", grammar, "exprs"));

/** All node types in a condensed CST. */
const typesIn = (node: any, into = new Set<string>()): Set<string> => {
    into.add(node.type);
    for (const child of node.children ?? []) typesIn(child, into);
    return into;
};

const hasError = (node: any): boolean =>
    node.type === "BAD" || (node.children ?? []).some(hasError);

/** Evaluate source under a specific grammar on a fresh task and module. */
const evalWith = (grammar: any, src: string): any => {
    const vm = makeVM();
    const task = new Task(vm, "test", 0);
    const mod = vm.createAndCacheModule(
        new URL(`test:///m${counter++}.bk`),
        null,
    );
    mod.grammar = grammar;
    return drive(
        task.eval(
            parseWith(grammar, src),
            new Context(task, mod, null, null),
            [],
        ),
    );
};

describe("rule ops", () => {
    test("addRule + addAlt", () => {
        const patched = applyGrammarPatches(backolonGrammar, [
            {
                op: "addRule",
                name: "yes",
                entry: {
                    def: op("boolean", "yes"),
                    run: makeFormFunc(function* () {
                        return true;
                    }),
                    literal: true,
                },
            },
            {
                op: "addAlt",
                rule: "atom",
                target: { rule: "boolean" },
                body: rule("yes"),
            },
        ]);
        expect(evalWith(patched, "yes")).toBe(true);
        expect(typesIn(parseWith(backolonGrammar, "yes"))).not.toContain(
            "boolean",
        );
    });
    test("overrideRule", () => {
        const patched = applyGrammarPatches(backolonGrammar, [
            {
                op: "overrideRule",
                name: "boolean",
                entry: {
                    def: op("boolean", "yes"),
                    run: makeFormFunc(function* () {
                        return true;
                    }),
                    literal: true,
                },
            },
        ]);
        expect(evalWith(patched, "yes")).toBe(true);
        expect(typesIn(parseWith(patched, "true"))).not.toContain("boolean");
    });
    test("removeRule", () => {
        const patched = applyGrammarPatches(backolonGrammar, [
            { op: "removeAlt", rule: "atom", target: { rule: "regex" } },
            { op: "removeRule", name: "regex" },
        ]);
        expect(typesIn(parseWith(backolonGrammar, "/abc/"))).toContain("regex");
        // nothing parses at all anymore
        expect(parseWith(patched, "/abc/").children).toHaveLength(0);
    });
    test("overrideAttrs", () => {
        const patched = applyGrammarPatches(backolonGrammar, [
            {
                op: "overrideAttrs",
                name: "add",
                attrs: { run: makeBinaryMethod("sub") },
            },
        ]);
        expect(evalWith(patched, "5 + 2")).toBe(3);
        expect(evalWith(backolonGrammar, "5 + 2")).toBe(7);
        expect((patched as any).add.def).toBe((backolonGrammar as any).add.def);
    });
    test("errors", () => {
        expect(() =>
            applyGrammarPatches(backolonGrammar, [
                {
                    op: "addRule",
                    name: "add",
                    entry: { def: op("operator", "++") },
                },
            ]),
        ).toThrow("backolon.grammar.rule_exists");
        expect(() =>
            applyGrammarPatches(backolonGrammar, [
                {
                    op: "overrideRule",
                    name: "nope",
                    entry: { def: op("operator", "++") },
                },
            ]),
        ).toThrow("backolon.grammar.no_such_rule");
        expect(() =>
            applyGrammarPatches(backolonGrammar, [
                { op: "removeRule", name: "nope" },
            ]),
        ).toThrow("backolon.grammar.no_such_rule");
    });
    test("immutable", () => {
        const before = (backolonGrammar as any).logical_and.def.options.length;
        applyGrammarPatches(backolonGrammar, [
            {
                op: "removeAlt",
                rule: "logical_and",
                target: { payload: "and" },
            },
            { op: "removeRule", name: "regex" },
        ]);
        expect((backolonGrammar as any).logical_and.def.options.length).toBe(
            before,
        );
        expect((backolonGrammar as any).regex).toBeDefined();
    });
});

describe("alt ops", () => {
    test("removeAlt", () => {
        const patched = applyGrammarPatches(backolonGrammar, [
            {
                op: "removeAlt",
                rule: "logical_and",
                target: { payload: "and" },
            },
        ]);
        expect(typesIn(parseWith(patched, "a && b")).has("logical_and")).toBe(
            true,
        );
        expect(typesIn(parseWith(patched, "a and b")).has("logical_and")).toBe(
            false,
        );
        expect(evalWith(patched, "true && false")).toBe(false);
    });
    test("addAlt", () => {
        const patched = applyGrammarPatches(backolonGrammar, [
            {
                op: "addRule",
                name: "bitwise_xor_word",
                entry: {
                    def: op("operator", "xor"),
                    run: makeBinaryMethod("xor"),
                },
            },
            {
                op: "addAlt",
                rule: "bitwise_op",
                target: { rule: "bitwise_xor" },
                body: rule("bitwise_xor_word"),
            },
        ]);
        expect(evalWith(patched, "6 xor 3")).toBe(5);
        expect(evalWith(patched, "6 ^ 3")).toBe(5);
    });
    test("overrideAlt", () => {
        const patched = applyGrammarPatches(backolonGrammar, [
            {
                op: "overrideAlt",
                rule: "logical_or",
                target: { payload: "||" },
                body: op("operator", "orelse"),
            },
        ]);
        expect(evalWith(patched, "false orelse true")).toBe(true);
        expect(typesIn(parseWith(patched, "a || b")).has("logical_or")).toBe(
            false,
        );
    });
    test("one or die", () => {
        expect(() =>
            applyGrammarPatches(backolonGrammar, [
                {
                    op: "removeAlt",
                    rule: "logical_and",
                    target: { payload: "xor" },
                },
            ]),
        ).toThrow("backolon.grammar.no_alternative");
        expect(() =>
            applyGrammarPatches(backolonGrammar, [
                {
                    op: "removeAlt",
                    rule: "assign_op",
                    target: { kind: "rule" },
                },
            ]),
        ).toThrow("backolon.grammar.ambiguous_alternative");
        expect(() =>
            applyGrammarPatches(backolonGrammar, [
                {
                    op: "removeAlt",
                    rule: "logical_and",
                    target: { payload: "and" },
                },
                {
                    op: "removeAlt",
                    rule: "logical_and",
                    target: { payload: "&&" },
                },
            ]),
        ).toThrow("backolon.grammar.last_alternative");
    });
});

describe("insertAbove", () => {
    const avgOps: PatchOp[] = [
        {
            op: "addRule",
            name: "avg",
            entry: {
                def: op("operator", "><"),
                run: makeFormFunc(function* (ctx, node) {
                    const { 0: leftNode, 1: rightNode } = node.children!;
                    const left = yield* ctx.task.eval(leftNode!, ctx, []);
                    const right = yield* ctx.task.eval(rightNode!, ctx, []);
                    return (left + right) / 2;
                }),
            },
        },
        {
            op: "insertAbove",
            above: "term",
            name: "avg_level",
            entry: {
                def: rule(
                    "binary_op",
                    rule("term"),
                    donate(rule("avg")),
                    rule("avg_level"),
                    rule("term"),
                    lookahead(false, rule("assign_op")),
                ),
            },
        },
    ];
    test("add precedence level", () => {
        const patched = applyGrammarPatches(backolonGrammar, avgOps);
        // the level itself: >< binds looser than * (term) and tighter than +
        expect(evalWith(patched, "2 >< 4")).toBe(3);
        expect(evalWith(patched, "2 * 3 >< 4")).toBe(5);
        expect(evalWith(patched, "2 >< 4 * 3")).toBe(7);
        expect(evalWith(patched, "10 - 2 >< 6")).toBe(6);
        // the levels around it are undisturbed
        expect(evalWith(patched, "2 + 3 * 4")).toBe(14);
        expect(evalWith(patched, "7 % 3")).toBe(1);
        // the base grammar cannot consume the new operator at all
        expect(parseWith(backolonGrammar, "2 >< 4").span.end).toBeLessThan(
            "2 >< 4".length,
        );
    });
    test("rewritten refs", () => {
        const patched = applyGrammarPatches(backolonGrammar, avgOps);
        const refs = (entry: any) =>
            JSON.stringify(entry.def).match(/"name":"term"/g)?.length ?? 0;
        expect(refs((patched as any).sum)).toBe(0);
        expect(JSON.stringify((patched as any).sum.def)).toContain(
            '"name":"avg_level"',
        );
        // term's own self-references survive: it still chains its operands
        expect(refs((patched as any).term)).toBe(
            refs((backolonGrammar as any).term),
        );
        expect(evalWith(patched, "2 * 3 * 4")).toBe(24);
    });
});

describe("Module#includeSyntax", () => {
    test("throws out memo", () => {
        const vm = makeVM();
        const patchModule = new Module([], new URL("test:///p.bk"), null);
        patchModule.patches.push({
            op: "removeAlt",
            rule: "logical_and",
            target: { payload: "and" },
        });
        const mod = vm.createAndCacheModule(new URL("test:///mm.bk"), null);
        mod.memo = { sentinel: {} } as any;
        mod.includeSyntax(patchModule);
        expect(mod.memo).toEqual({});
        expect(mod.grammar).not.toBe(backolonGrammar);
        const task = new Task(vm, "test", 0);
        const value = drive(
            task.eval(
                parseWith(mod.grammar, "true && false"),
                new Context(task, mod, null, null),
                [],
            ),
        );
        expect(value).toBe(false);
        // a fresh module is unaffected
        const other = vm.createAndCacheModule(
            new URL("test:///other.bk"),
            null,
        );
        expect(other.grammar).toBe(backolonGrammar);
    });
    test("no patch is noop", () => {
        const vm = makeVM();
        const mod = vm.createAndCacheModule(new URL("test:///e2.bk"), null);
        const memo = mod.memo;
        mod.includeSyntax(new Module([], new URL("test:///e.bk"), null));
        expect(mod.grammar).toBe(backolonGrammar);
        expect(mod.memo).toBe(memo);
    });
});

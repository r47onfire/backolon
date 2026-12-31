import { format } from "@r47onfire/lyra";
import type { ParseOptions } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import type { test } from "bun:test";
import {
    ARGUMENTS_SIG,
    backolonGrammar,
    BackolonVM,
    BaseBackolonError,
    Builtin,
    Context,
    english,
    Finder,
    Importer,
    IndexResolver,
    objectEntries,
    parseBackolon,
    RuntimeError,
    Task,
    type TaskGen,
} from "../src";
import { reprOf } from "../src/obj/repr";

type VFS = Record<string, string>;

class TestFinder extends Finder {
    match(url: URL) {
        return this;
    }
    *stat(ctx: any, path: URL) {
        return this.vfs[path.href] !== undefined;
    }
    *getText(ctx: any, path: URL) {
        return this.vfs[path.href]!;
    }
    vfs: VFS = {};
}

export const vfs = (vm: BackolonVM, files: VFS) => {
    Object.assign((vm.importer.finders[0] as TestFinder).vfs, files);
};

export const vfsURL = (file: string) => new URL(file, "test:///");
export const MAIN = vfsURL("main.bk");

export const main = (vm: BackolonVM, file: string) =>
    vfs(vm, { [MAIN.href]: file });

/** Parse source text the way the module loader does. */
export const parseSource = (src: string, options?: ParseOptions) =>
    condenseCST(
        parseBackolon(
            src,
            MAIN,
            0,
            "exprs",
            backolonGrammar,
            "exprs",
            "BAD",
            {},
            options,
        ),
    );

/**
 * Parse budget for fuzz inputs: well under the default, so a pathological
 * mutant is a quick syntax error instead of eating the fuzzer's memory, but
 * above every seed (the largest, a whole stdlib .bk file, parses in about 366k
 * steps at depth about 623; documentation cells stay under about 42k steps at
 * depth about 434).
 */
export const FUZZ_PARSE_OPTIONS: ParseOptions = {
    maxSteps: 524288,
    maxDepth: 1024,
};

/**
 * Cap the automatic fuzz size so we don't end up with a 10MB input. With the
 * versifier off (see fuzzer_main.ts) jsfuzz's own mutation caps inputs at 4096
 * bytes and the largest seed is under this, so the cap should never trigger; it
 * is a backstop, not the mechanism.
 */
export const FUZZ_MAX_INPUT_SIZE = 10240;

/**
 * Loop + tail-call iterations a fuzz input may run before the harness stops it.
 * Most things don't need it but one of the Python tail-recursion seeds can
 * occasionally get mutated into something that recurses infinitely, so this
 * prevents a hang.
 */
export const FUZZ_STEP_LIMIT = 8192;

/**
 * Count loop_check and tail_call_check audit events and throw once past the
 * limit ({@link FUZZ_STEP_LIMIT}). Jsfuzz does not count it as a crash.
 */
/**
 * Total estimated bytes a fuzz input may allocate in large chunks
 * (allocation_check audit events) before the harness stops it. Per-operation
 * caps alone do not bound a loop that retains a capped result every iteration;
 * this bounds the sum. Seeds allocate far less.
 */
export const FUZZ_ALLOCATION_LIMIT = 64 * 1024 * 1024;

// Host constructors whose first numeric argument is a length: constructing
// one huge is a single allocation no loop audit can see inside.
const LENGTH_CONSTRUCTORS = new Map<unknown, number>([
    [ArrayBuffer, 1],
    [Int8Array, 1],
    [Uint8Array, 1],
    [Uint8ClampedArray, 1],
    [Int16Array, 2],
    [Uint16Array, 2],
    [Int32Array, 4],
    [Uint32Array, 4],
    [Float32Array, 4],
    [Float64Array, 8],
    [BigInt64Array, 8],
    [BigUint64Array, 8],
]);

export const installFuzzStepLimit = (vm: BackolonVM): void => {
    let steps = 0;
    const check = () => {
        if (++steps > FUZZ_STEP_LIMIT)
            throw new RuntimeError("backolon.eval.step_limit", [
                FUZZ_STEP_LIMIT,
            ]);
    };
    vm.on("loop_check", check);
    vm.on("tail_call_check", check);
    let allocated = 0;
    const charge = (bytes: number) => {
        allocated += bytes;
        if (allocated > FUZZ_ALLOCATION_LIMIT)
            throw new RuntimeError("backolon.eval.step_limit", [
                FUZZ_ALLOCATION_LIMIT,
            ]);
    };
    vm.on("allocation_check", charge);
    vm.on("construct_js_function", ([ctor, args]) => {
        const unit = LENGTH_CONSTRUCTORS.get(ctor);
        if (unit !== undefined && typeof args[0] === "number")
            charge(args[0] * unit);
        else if ((ctor as unknown) === Array && typeof args[0] === "number")
            charge(args[0] * 8);
    });
};

/**
 * A VM for tests: its builtins module defines a `print` that appends to
 * {@link out} instead of writing anywhere, so tests can assert on what a program
 * printed.
 */
export class TestVM extends BackolonVM {
    out: string[] = [];
    print: Builtin<typeof ARGUMENTS_SIG, void>;
    constructor(null_: boolean) {
        super(
            new Importer(new IndexResolver(), [
                null_ ? new NullFinder() : new TestFinder(),
            ]),
        );
        this.print = this.builtins.get("print");
    }
    *printhook(
        ctx: Context,
        items: unknown[],
        stream?: unknown,
    ): TaskGen<void> {
        const parts: string[] = [];
        for (const item of items)
            parts.push(
                typeof item === "string" ? item : yield* reprOf(ctx, item),
            );
        this.out.push(parts.join(" "));
    }
    *inputhook(
        ctx: Context,
        prompt?: unknown,
        stream?: unknown,
    ): TaskGen<string | null> {
        return null;
    }
    /**
     * Evaluate source text in a fresh module environment and return its value,
     * synchronously (this is {@link BackolonVM.eval} over the parsed form).
     * `bindings` pre-populates the environment, for tests of name lookup and
     * interpolation.
     */
    evalStr(
        src: string,
        bindings?: Record<string, any>,
        suppressErrorPrint = false,
        parseOptions?: ParseOptions,
    ): any {
        try {
            const mod = this.createAndCacheModule(vfsURL("eval.bk"), null);
            if (bindings) {
                for (const [name, value] of Object.entries(bindings)) {
                    mod.bindings.set(name, value);
                }
            }
            return this.eval(parseSource(src, parseOptions), mod);
        } catch (e) {
            if (e instanceof BaseBackolonError && !suppressErrorPrint) {
                const key = e.message;
                e.message = format(`{${key}}`, e.offense, {
                    catalog: english,
                });
                console.error("VM Error caught!\n" + e.toString());
                e.message = key;
            }
            throw e;
        }
    }
}

/**
 * A finder that serves nothing: it claims it can load every file, and then says
 * the file doesn't exist.
 */
export class NullFinder extends Finder {
    match() {
        return this;
    }
    *stat() {
        return false;
    }
}

/** Drive a generator that never yields a promise to completion. */
export const drive = <T>(gen: TaskGen<T>): T => {
    let step = gen.next();
    while (!step.done) step = gen.next(step.value);
    return step.value;
};

/**
 * A test VM with no finders and an empty builtins module in place of the real
 * one, so the code under test runs against the bare grammar handlers with no
 * stdlib bindings in scope.
 */
export const makeBareVM = () => {
    const vm = new TestVM(true);
    vm.builtins.bindings.clear();
    return vm;
};

/** A test VM with no finders and the real builtins module. */
export const makeVMWithBuiltins = () => new TestVM(false);

let n = 0;
/**
 * Parse `src` as a fresh module's body and evaluate it, returning the value of
 * its last statement. `seeds` are added as ordinary bindings and `consts` as
 * constant ones before the module runs.
 */
export const evalIn = (
    vm: BackolonVM,
    src: string,
    variables: Record<string, any> = {},
    consts: Record<string, any> = {},
) => {
    const url = new URL(`test:///eval${n++}.bk`);
    const mod = vm.createAndCacheModule(url, null);
    for (const [name, value] of objectEntries(variables)) mod.add(name, value);
    for (const [name, value] of objectEntries(consts)) mod.const(name, value);
    const task = vm.createTask("test", 0);
    const form = condenseCST(
        parseBackolon(
            src,
            url,
            0,
            "exprs",
            mod.grammar,
            "exprs",
            "BAD",
            mod.memo,
        ),
    );
    return drive(task.eval(form, new Context(task, mod, null, null), []));
};

/**
 * Run `src` to completion synchronously in a fresh VM, swallowing Backolon
 * errors (they are the program's fault, not a crash). Anything else escaping is
 * a bug (for the fuzzer).
 */
export const runSync = (
    src: string,
    suppressErrorPrint = false,
    parseOptions?: ParseOptions,
): void => {
    try {
        const vm = makeVMWithBuiltins();
        installFuzzStepLimit(vm);
        vm.evalStr(src, undefined, suppressErrorPrint, parseOptions);
    } catch (e) {
        if (
            !(e instanceof BaseBackolonError) ||
            (e instanceof RuntimeError && e.message === "backolon.eval.panic")
        )
            throw e;
    }
};

export const testTest = (
    testFn: typeof test,
    name: string,
    fn: (vm: TestVM) => void | Promise<void>,
) =>
    testFn(name, async () => {
        await fn(makeVMWithBuiltins());
    });

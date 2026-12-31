import { createHash } from "crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import {
    BackolonVM,
    Context,
    Importer,
    IndexResolver,
    LazyBuiltinModule,
    Module,
    Task,
} from "../src";
import { FUZZ_MAX_INPUT_SIZE } from "../test/utils";

/**
 * Generate the fuzzer seed corpus in test/fuzz/inputs from code that is already
 * known to be interesting Backolon: every code cell of the documentation
 * notebooks, the stdlib `.bk` sources whole, and the known names by themselves
 * (builtins, stdlib module members, grammar keywords), so mutation also starts
 * from small inputs that already spell real names correctly. jsfuzz mutates
 * from these instead of from nothing, so it starts out reaching real stdlib
 * paths (and, with the fuzzer build's Backolon coverage, gets credit for
 * reaching new ones).
 *
 * Seeds are written as `seed-<hash>` files and only those are ever overwritten;
 * inputs jsfuzz or the user put there are left alone. The directory is
 * gitignored -- the corpus is generated, not committed.
 */
const outDir = "test/fuzz/inputs";
mkdirSync(outDir, { recursive: true });

const seeds = new Set<string>();
const add = (source: string) => {
    const trimmed = source.trim();
    if (trimmed) seeds.add(trimmed + "\n");
};

const walk = (dir: string, ext: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        return entry.isDirectory()
            ? walk(path, ext)
            : entry.name.endsWith(ext)
              ? [path]
              : [];
    });

for (const notebook of walk("website/docs", ".json")) {
    const { cells } = JSON.parse(readFileSync(notebook, "utf8"));
    for (const cell of cells ?? [])
        if (cell.cell_type === "code") add(cell.source.join(""));
}
for (const bk of walk("src", ".bk")) add(readFileSync(bk, "utf8"));

// Known names, enumerated from a real VM so the list cannot drift from the
// stdlib: each builtin bare and called, each other core module member
// reached through an import, and each grammar keyword bare.
class SeedVM extends BackolonVM {
    *printhook() {}
    *inputhook() {
        return "";
    }
}
const vm = new SeedVM(new Importer(new IndexResolver(), []));
for (const [href, mod] of Object.entries(vm.modules)) {
    if (!(mod instanceof Module)) continue;
    if (mod instanceof LazyBuiltinModule && !mod.loaded) {
        const task = new Task(vm, href, 0);
        task.gen = mod.ensureLoaded(new Context(task, mod, null, null));
        task.step();
        while (!task.done) task.sync();
    }
    for (const name of mod.exports) {
        if (typeof name !== "string") continue;
        if (href === "core:builtins") {
            add(name);
            add(`${name}()`);
        } else {
            add(`let m = import "${href}"\nm.${name}`);
            add(`let m = import "${href}"\nm.${name}()`);
        }
    }
}
for (const file of walk("src/runtime", ".ts")) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/kw\("keyword",\s*"([^"]+)"\)/g))
        add(match[1]!);
}

for (const seed of seeds) {
    // A seed over the harness cap would silently never run; fail loudly so
    // the cap gets raised instead (see FUZZ_MAX_INPUT_SIZE).
    if (Buffer.byteLength(seed) > FUZZ_MAX_INPUT_SIZE)
        throw new Error(
            `seed of ${Buffer.byteLength(seed)} bytes exceeds ` +
                `FUZZ_MAX_INPUT_SIZE (${FUZZ_MAX_INPUT_SIZE}): ` +
                seed.slice(0, 80),
        );
    const hash = createHash("sha256").update(seed).digest("hex").slice(0, 16);
    writeFileSync(join(outDir, `seed-${hash}`), seed);
}
console.log(`Wrote ${seeds.size} seed inputs to ${outDir}`);

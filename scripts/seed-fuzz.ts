import { createHash } from "crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";

/**
 * Generate the fuzzer seed corpus in test/fuzz/inputs from code that is already
 * known to be interesting Backolon: every code cell of the documentation
 * notebooks, and the stdlib `.bk` sources whole. jsfuzz mutates from these
 * instead of from nothing, so it starts out reaching real stdlib paths (and,
 * with the fuzzer build's Backolon coverage, gets credit for reaching new
 * ones).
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

for (const seed of seeds) {
    const hash = createHash("sha256").update(seed).digest("hex").slice(0, 16);
    writeFileSync(join(outDir, `seed-${hash}`), seed);
}
console.log(`Wrote ${seeds.size} seed inputs to ${outDir}`);

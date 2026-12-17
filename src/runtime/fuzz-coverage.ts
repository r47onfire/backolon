import type { CSTNode } from "@r47onfire/nebula";

// Provided by scripts/build-for-fuzzer.ts; unset in every other build.
declare global {
    const BACKOLON_FUZZ_COVERAGE: boolean | undefined;
}

/**
 * Coverage for code written in Backolon itself (the stdlib `.bk` files), for
 * the fuzzer build only.
 *
 * Jsfuzz measures coverage by counting nonzero counters in the istanbul
 * `global.__coverage__` object, which only knows about the Javascript bundle.
 * The Backolon-written parts of the stdlib are frozen CSTs in that bundle, so
 * istanbul sees one opaque blob where e.g. sort.bk's quicksort partition loop
 * lives. Recording each evaluated `.bk` node here, in the same shape istanbul
 * uses, makes jsfuzz treat reaching a new stdlib path as new coverage and keep
 * the input that found it.
 *
 * Only `.bk`-origin nodes are recorded: fuzz-input nodes would mint a fresh
 * counter for every mutated span and report endless fake new coverage. Counters
 * are created on first execution (jsfuzz only counts nonzero entries, so a
 * counter appearing is exactly the signal it wants); there is no pre-registered
 * skeleton of unreached nodes.
 *
 * The sole caller is gated on the `BACKOLON_FUZZ_COVERAGE` build define, which
 * only scripts/build-for-fuzzer.ts sets, so normal builds and tests never run
 * this.
 */
export const recordFuzzCoverage = (form: CSTNode<any>): void => {
    // Try very hard to not crash the program, since a crash here masks
    // the real bug.
    const span = form?.span;
    if (!span?.file) return;
    const { file, begin, end } = span;
    // frozen:// is the .bk plugin's URL for bundled stdlib files,
    // core: is bkBody's for unbundled ones. Anything else ending in
    // .bk (the fuzz input itself is test:///main.bk) is not stdlib.
    if (file.protocol !== "frozen:" && file.protocol !== "core:") return;
    if (!file.pathname.endsWith(".bk")) return;
    const coverage = ((globalThis as any).__coverage__ ??= {});
    const entry = (coverage[file.href] ??= {
        path: file.href,
        s: {},
        f: {},
        b: {},
    });
    const key = `${form.type}@${begin}-${end}`;
    entry.s[key] = (entry.s[key] ?? 0) + 1;
};

import { createInstrumenter } from "istanbul-lib-instrument";
import plugin from "../src/plugin";
import { build } from "./build-common";

await build({
    target: "node",
    minify: false,
    format: "cjs",
    entrypoints: ["test/fuzz/fuzzer_main.ts"],
    naming: "[name].js",
    outdir: "dist/",
    plugins: [plugin],
    // Record coverage of Backolon-written stdlib code (see
    // src/runtime/fuzz-coverage.ts) in jsfuzz's __coverage__.
    define: { BACKOLON_FUZZ_COVERAGE: "true" },
});
await Bun.write("dist/package.json", JSON.stringify({ type: "commonjs" }));
// Manually instrument the code since Bun doesn't have any hookRequire
// ...the advantage of doing it manually is we can now pass compact: false!
const bundle = Bun.file("dist/fuzzer_main.js");
const instrumenter = createInstrumenter({ compact: false });
await Bun.write(
    "dist/fuzzer_main.js",
    instrumenter.instrumentSync(await bundle.text(), "dist/fuzzer_main.js"),
);
console.log("Build for fuzzer OK");

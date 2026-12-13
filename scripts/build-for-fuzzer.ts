import { createInstrumenter } from "istanbul-lib-instrument";
import plugin from "../src/plugin";
import { build } from "./build-common";

await build({
    target: "node",
    minify: false,
    format: "cjs",
    entrypoints: ["test/fuzz/fuzzer_main.cts"],
    // jsfuzz's istanbul hookRequire only instruments requires of .js files
    // and not .cjs -- weird...
    naming: "[name].js",
    outdir: "dist/",
    plugins: [plugin],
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

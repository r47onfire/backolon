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
console.log("Build for fuzzer OK");

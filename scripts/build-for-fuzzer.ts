import plugin from "../src/plugin";
import { build } from "./build-common";

await build({
    target: "node",
    minify: false,
    format: "cjs",
    entrypoints: ["test/fuzz/fuzzer_entrypoint.ts"],
    naming: "[name].cjs",
    outdir: "dist/",
    plugins: [plugin],
});
console.log("Build for fuzzer OK");

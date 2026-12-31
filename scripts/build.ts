import { chmodSync } from "node:fs";
import plugin from "../src/plugin";
import { build } from "./build-common";

await build({
    splitting: true,
    outdir: "dist/",
    entrypoints: ["src/index.ts", "src/plugin/index.ts", "src/cli.ts"],
    naming: {
        entry: "[dir]/[name].[ext]",
        chunk: "[dir]/[hash].[ext]",
    },
    minify: process.argv.includes("--minify"),
    plugins: [plugin],
    target: "node",
});
chmodSync("dist/cli.js", 0o755);
console.log("Build OK");

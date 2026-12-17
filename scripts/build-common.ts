import { BuildConfig } from "bun";

/**
 * Bundled, builtins.bk is already a frozen CST (the .bk plugin), so the
 * unbundled fallback in vm.ts that reads and parses the file text is dead code
 * -- but its fs import would still land in the bundle (and break
 * browser/commonjs builds). Comment the read out. (oven-sh/bun#29243 is why
 * this is a plugin and not tree-shaking).
 */
const stdlibFallbackFix = {
    name: "stdlib-fallback-fix",
    setup(build: any) {
        build.onLoad(
            { filter: /(core\/[^\/]+|moduleHelper)\.ts$/ },
            async (args: any) => {
                return {
                    contents: (await Bun.file(args.path).text())
                        .replace(/import.+?"node:fs";/, "// fs import removed")
                        .replace(
                            /readFileSync\(.+?\)/,
                            '(() => { throw "unreachable" })()',
                        ),
                    loader: "ts",
                };
            },
        );
    },
};

export async function build(options: BuildConfig) {
    (options.plugins ??= []).unshift(stdlibFallbackFix);
    (options.define ??= {}).BUNDLE ??= "true";
    await Bun.build({
        sourcemap: true,
        target: "browser",
        format: "esm",
        ...options,
    });
}

import { BuildConfig } from "bun";

/**
 * Bundled, stdlib.bk is already a frozen CST (the .bk plugin), so the unbundled
 * fallback in vm.ts that reads and parses the file text is dead code -- but its
 * fs import would still land in the bundle (and break browser/commonjs builds).
 * Comment the read out. (oven-sh/bun#29243 is why this is a plugin and not
 * tree-shaking).
 */
const stdlibFallbackFix = {
    name: "stdlib-fallback-fix",
    setup(build: any) {
        build.onLoad({ filter: /src\/runtime\/vm\.ts$/ }, async (args: any) => {
            const text = await Bun.file(args.path).text();
            return {
                contents: text
                    .replace(
                        'import { readFileSync } from "fs";',
                        "// fs import removed",
                    )
                    .replace(
                        'readFileSync(stdlibAst as unknown as string, "utf8")',
                        '(() => { throw "unreachable" })()',
                    ),
                loader: "ts",
            };
        });
    },
};

export async function build(options: BuildConfig) {
    (options.plugins ??= []).unshift(stdlibFallbackFix);
    await Bun.build({
        sourcemap: true,
        target: "browser",
        format: "esm",
        define: { BUNDLE: "true" },
        ...options,
    });
}

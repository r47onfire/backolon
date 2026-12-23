import { BuildConfig } from "bun";

export interface BuildOptions extends BuildConfig {
    /** Rebuild in-process when src/website/scripts change. */
    watch?: boolean;
}

export async function build(options: BuildOptions) {
    const { watch, ...config } = options;
    // Bun has no watchFiles/BuildConfig.watch: importing every source
    // file as text registers it with Bun's runtime watcher, so running
    // the build script under `bun --watch` rebuilds on any change.
    if (watch)
        for (const dir of ["src", "website", "scripts"])
            for await (const file of new Bun.Glob(dir + "/**/*").scan())
                await import(process.cwd() + "/" + file + "?", {
                    with: { type: "text" },
                }).catch(() => undefined);
    const run = () =>
        Bun.build({
            sourcemap: true,
            target: "browser",
            format: "esm",
            ...config,
        });
    await run();
}

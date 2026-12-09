import { parseToCST } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import type { Context } from "../context";
import type { BackolonVM, TaskGen } from "../vm";
import type { Importer } from "./importer";
import type { Module } from "./module";
import { backolonGrammar } from "../builtins/grammar";

/**
 * Object whose job it is to download or open the file and then load its
 * contents into a module object.
 */
export abstract class Loader {
    /**
     * Returns itself or another loader that will load the module via its
     * {@link load} implementation, or undefined if this loader doesn't know how
     * to load this URL.
     */
    abstract match(url: URL): Loader | undefined;
    /**
     * Called when this loader has been selected to load the given URL into the
     * given {@link Module}. Should push opcodes to do so.
     */
    abstract load(
        ctx: Context,
        module: Module,
        url: URL,
        importer: Importer,
    ): TaskGen<void>;
}

/** Loader that handles loading the Javascript modules via `import()`. */
export class JavascriptModuleLoader extends Loader {
    match(url: URL): Loader | undefined {
        if (url.pathname.endsWith(".js")) return this;
    }
    *load(ctx: Context, module: Module, url: URL, importer: Importer) {
        yield* (yield* importer.getImport(ctx, url)).setup(
            module,
            url.searchParams,
            ctx.task.vm,
        );
    }
}

/** Loader that handles loading compiled / pre-parsed JSON modules */
export class JSONModuleLoader extends Loader {
    match(url: URL): Loader | undefined {
        if (url.pathname.endsWith(".bk.json")) return this;
    }
    *load(ctx: Context, module: Module, url: URL, importer: Importer) {
        module.frozen = true;
        return yield* ctx.task.eval(
            yield* importer.getJSON(ctx, url),
            ctx.setEnv(module),
            [],
        );
    }
}

/**
 * Parse `text` as the body of `module` and evaluate it in the module's own
 * environment.
 */
export function* loadModuleText(
    ctx: Context,
    module: Module,
    url: URL,
    text: string,
): TaskGen<void> {
    // TODO: one expression at a time to allow parser mod loop
    const modCtx = ctx.setEnv(module);
    const forms = condenseCST(
        parseToCST(
            text,
            url,
            0,
            "exprs",
            module.grammar,
            "exprs",
            "BAD",
            module.memo,
        ),
    );
    yield* ctx.task.eval(forms, modCtx, []);
}

/** Loader that handles loading Backolon source code */
export class BackolonSourceModuleLoader extends Loader {
    match(url: URL): Loader | undefined {
        if (url.pathname.endsWith(".bk")) return this;
    }
    *load(ctx: Context, module: Module, url: URL, importer: Importer) {
        yield* loadModuleText(
            ctx,
            module,
            url,
            yield* importer.getText(ctx, url),
        );
    }
}

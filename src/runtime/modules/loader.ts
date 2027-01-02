import { condenseCST } from "@r47onfire/nebula/compile";
import { Ellipsis } from "../../obj/no_truth_value";
import { parseBackolon } from "../../parse";
import type { Context } from "../context";
import type { useBuiltin } from "../stdlib";
import type { TaskGen } from "../vm";
import type { Importer } from "./importer";
import type { Module } from "./module";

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
            ctx.setScope(module),
            [],
        );
    }
}

/**
 * Parse `text` as the body of `module` and evaluate it in the module's own
 * environment, one statement at a time. A statement that changes the grammar
 * (see {@link useBuiltin}) affects the parsing of every statement after it in
 * the same file, but only in that file as parser state is module-scoped.
 */
export function* loadModuleText(
    ctx: Context,
    module: Module,
    url: URL,
    text: string,
): TaskGen<any> {
    // before parsing, so even a syntax error in this file can show the
    // source line it points at
    ctx.task.vm.registerSource(url, text);
    const modCtx = ctx.setScope(module);
    let index = 0;
    let result: any = undefined;
    while (index < text.length) {
        // can't cache-read the grammar and memo since use() might have replaced it
        const statement = condenseCST(
            parseBackolon(
                text,
                url,
                index,
                "next_expr",
                module.grammar,
                "next_expr",
                "BAD",
                module.memo,
            ),
        );
        // next_expr is nonempty, so a round always consumes something:
        // unparseable text error-recovers into a BAD node, whose
        // evaluation is the syntax error (with its span for highlighting)
        const value = yield* ctx.task.eval(statement, modCtx, []);
        // a trailing empty statement is Ellipsis; it must not overwrite
        // the last real statement's value
        if (value !== Ellipsis) result = value;
        index = statement.span.end;
    }
    return result;
}

/**
 * Loader that handles loading Backolon source code. `.bk` is only the suggested
 * extension (and the one resolution adds automatically); any explicitly named
 * text file is Backolon source, whatever its extension or lack of one. This
 * loader is last in the default list, so the special `.js` and `.bk.json`
 * loaders keep precedence over it.
 */
export class BackolonSourceModuleLoader extends Loader {
    match(url: URL): Loader | undefined {
        if (!url.pathname.endsWith("/")) return this;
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

import { parseToCST } from "@r47onfire/nebula";
import { condenseCST } from "@r47onfire/nebula/compile";
import { BSyntaxError } from "../../errors/classes";
import type { Context } from "../context";
import { handleError } from "../trycatch";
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
            ctx.setEnv(module),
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
    const modCtx = ctx.setEnv(module);
    let index = 0;
    let result: any = undefined;
    for (;;) {
        // can't cache-read the grammar and memo since use() might have replaced it
        const statement = condenseCST(
            parseToCST(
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
        // a round that consumed nothing must be the end of the file;
        // anything left over that is not blank is a syntax error, not
        // silently dropped (f( must not just evaluate to f)
        if (statement.span.end <= index) {
            const rest = text.slice(index);
            if (/[^\s;]/.test(rest))
                return yield* handleError(
                    modCtx,
                    new BSyntaxError("backolon.syntax.unparsed", [rest.trim()]),
                );
            return result;
        }
        // an empty round (trailing newline/semicolon) has no value of its
        // own; it must not overwrite the last real statement's
        const value = yield* ctx.task.eval(statement, modCtx, []);
        if (statement.children?.length) result = value;
        index = statement.span.end;
    }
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

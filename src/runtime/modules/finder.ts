import { CSTNode, Span } from "@r47onfire/nebula";
import { parse } from "lib0/json";
import { NamespaceResolver, unsloink } from "sloink";
import { prototypeDefaults } from "../../utils";
import type { Context } from "../context";
import type { TaskGen } from "../vm";
import type { Importer } from "./importer";
import { JSModule } from "./jsmod";

const defaultDecoder = new TextDecoder();

/**
 * A source of module files for a particular kind of URL (a filesystem, an HTTP
 * host, an in-memory map, ...).
 *
 * {@link Importer} asks each registered `Finder` to {@link match} a URL; the
 * first non-undefined result becomes responsible for fetching that URL's
 * contents through the `get*` methods.
 */
export abstract class Finder {
    declare resolver: NamespaceResolver;
    static {
        prototypeDefaults(this, {
            resolver: new NamespaceResolver({
                CSTNode,
                Span,
            }),
        });
    }
    /**
     * Returns the finder that serves `url` (usually `this`), or undefined if
     * this finder doesn't handle URLs like it.
     */
    abstract match(url: URL): Finder | undefined;
    /** Whether a file exists at `url`. */
    abstract stat(ctx: Context, url: URL): TaskGen<boolean>;
    /**
     * The raw bytes of the file at `path`. The base implementation just throws;
     * finders override the fetch methods for the URLs they serve.
     */
    *getBytes(ctx: Context, path: URL): TaskGen<Uint8Array> {
        throw new Error("getBytes() not implemented");
    }
    /** The file at `path`, decoded as UTF-8 text. */
    *getText(ctx: Context, path: URL): TaskGen<string> {
        return defaultDecoder.decode(yield* this.getBytes(ctx, path));
    }
    /** The file at `path`, parsed as JSON. */
    *getJSON(ctx: Context, path: URL): TaskGen<CSTNode<any>> {
        return unsloink(parse(yield* this.getText(ctx, path)), this.resolver);
    }
    /**
     * The file at `path`, imported as a Javascript module. By default, this
     * `import()`s the given URL directly, without going through other methods,
     * and relies on the Javascript engine's ability to find and load the file.
     */
    *getImport(ctx: Context, path: URL): TaskGen<JSModule> {
        return yield import(path.href);
    }
}

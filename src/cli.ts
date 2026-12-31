#!/usr/bin/env bun
/**
 * The `backolon` command-line entrypoint: run a file, a `-c`/`-e` string, or
 * standard input, python-style. Built to `dist/cli.js` (the package's `bin`);
 * not part of the library API.
 */
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import * as readline from "node:readline/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as argparse from "argparse";
import { LinkedList_toArray } from "@r47onfire/game-math";
import { format } from "@r47onfire/lyra";
import { version } from "../package.json";
import {
    BackolonVM,
    BaseBackolonError,
    callValue,
    compressStackTree,
    Context,
    english,
    Finder,
    Importer,
    IndexResolver,
    KeyboardInterrupt,
    nameStackEntryKind,
    StackEntryKind,
    type StackTreeNode,
    type TaskGen,
} from "./index";

/** Serves `file:` URLs from the local filesystem, for imports. */
class FileFinder extends Finder {
    match(url: URL) {
        return url.protocol === "file:" ? this : undefined;
    }
    *stat(ctx: Context, url: URL): TaskGen<boolean> {
        // a file, not just something that exists: a directory must fall
        // through to the resolver's index candidates, not be loaded itself
        try {
            return statSync(fileURLToPath(url)).isFile();
        } catch {
            return false;
        }
    }
    *getBytes(_: Context, url: URL): TaskGen<Uint8Array> {
        return readFileSync(fileURLToPath(url));
    }
}

/** Source text by URL, for traceback snippets of -c/-e/stdin code. */
const sources = new Map<string, string>();

class CliVM extends BackolonVM {
    #rl: readline.Interface | undefined;
    #lines: AsyncIterator<string> | undefined;
    constructor() {
        super(new Importer(new IndexResolver(), [new FileFinder()]));
    }
    *printhook(
        ctx: Context,
        items: unknown[],
        stream?: unknown,
    ): TaskGen<void> {
        const parts: string[] = [];
        for (const item of items)
            parts.push(
                typeof item === "string"
                    ? item
                    : yield* callValue(
                          ctx,
                          this.builtins.get("repr"),
                          undefined,
                          [item],
                          true,
                      ),
            );
        const text = parts.join(" ") + "\n";
        if (stream === "stderr") process.stderr.write(text);
        else if (
            stream !== undefined &&
            typeof (stream as any)?.write === "function"
        )
            (stream as any).write(text);
        else process.stdout.write(text);
    }
    *inputhook(ctx: Context, prompt?: unknown): TaskGen<string | null> {
        // input()'s prompt defaults to null, not undefined
        if (prompt !== undefined && prompt !== null)
            process.stdout.write(
                typeof prompt === "string"
                    ? prompt
                    : ((yield* callValue(
                          ctx,
                          this.builtins.get("repr"),
                          undefined,
                          [prompt],
                          true,
                      )) as string),
            );
        // The async iterator, not rl.question(): question() never settles
        // at EOF under Bun, and drops a final line with no trailing
        // newline; the iterator yields that line, then done -> null.
        // Created lazily, so a program read from stdin is not competing
        // with readline for the same bytes.
        this.#rl ??= readline.createInterface({
            input: process.stdin,
            output: process.stdout,
        });
        this.#lines ??= this.#rl[Symbol.asyncIterator]();
        const next = yield this.#lines.next();
        return next.done ? null : next.value;
    }
    close() {
        this.#rl?.close();
    }
}

/** The source line a frame points at, if it can be had. */
const sourceLine = (node: Extract<StackTreeNode, { leaf: true }>) => {
    const { location } = node;
    let text = sources.get(location.file.href);
    if (text === undefined && location.file.protocol === "file:") {
        try {
            text = readFileSync(fileURLToPath(location.file), "utf8");
            sources.set(location.file.href, text);
        } catch {
            return undefined;
        }
    }
    return text?.split("\n")[location.startLine];
};

/**
 * Traceback lines at a verbosity, with the web REPL's meaning: a frame is shown
 * when its kind is at most the verbosity (StackEntryKind: 0 syntax, 1 function,
 * 2 macro expansion result, 3 parameter, 4 control flow), except the first
 * frame, which is always shown.
 */
const formatTraceback = (
    nodes: readonly StackTreeNode[],
    verbosity: StackEntryKind,
    indent = "",
) => {
    const lines: string[] = [];
    for (const [i, node] of nodes.entries()) {
        if (!node.leaf) {
            lines.push(`${indent}repeated ${node.count} times:`);
            lines.push(
                ...formatTraceback(node.children, verbosity, indent + "  "),
            );
            continue;
        }
        if (!(indent === "" && i === 0) && node.kind > verbosity) continue;
        const { location } = node;
        lines.push(
            `${indent}at ${nameStackEntryKind(node)} ` +
                `${location.file.href}:${location.startLine + 1}:` +
                `${location.startCol + 1}`,
        );
        const line = sourceLine(node);
        if (line !== undefined) {
            const carets =
                " ".repeat(location.startCol) +
                "^".repeat(
                    Math.max(
                        1,
                        (location.endLine === location.startLine
                            ? location.endCol
                            : line.length) - location.startCol,
                    ),
                );
            lines.push(`${indent}${line}`, `${indent}${carets}`);
        }
    }
    return lines;
};

/** An error as the CLI prints it: name, english message, traceback. */
const formatError = (error: unknown, verbosity: StackEntryKind): string => {
    if (!(error instanceof BaseBackolonError))
        return String((error as any)?.stack ?? error);
    let message: string;
    try {
        message = format(`{${error.message}}`, error.offense, {
            catalog: english,
        });
    } catch {
        message = error.message ?? "";
    }
    const lines = [
        `${error.name}: ${message}`,
        ...formatTraceback(
            compressStackTree(LinkedList_toArray(error.traceback)),
            verbosity,
        ),
    ];
    if (error.cause !== undefined)
        lines.push(
            "caused by:",
            ...formatError(error.cause, verbosity)
                .split("\n")
                .map((l) => "  " + l),
        );
    for (const child of error.children)
        lines.push(
            ...formatError(child, verbosity)
                .split("\n")
                .map((l) => "  " + l),
        );
    return lines.join("\n");
};

const main = async (): Promise<number> => {
    const parser = new argparse.ArgumentParser({
        prog: "backolon",
        description:
            "Run Backolon code. With no file, read the program from " +
            'standard input ("-" as the file does the same, and lets ' +
            "args follow it).",
        epilog:
            "Arguments after the file (or after -c/-e code) are the " +
            "script's: they are in core:sys's argv after argv.0, which " +
            'is the file as given, "-c", "-e", or "-" for standard ' +
            "input. Exit status is 0 on success, 1 if the program " +
            "raised, 2 for a bad command line.",
    });
    const group = parser.add_mutually_exclusive_group();
    group.add_argument("-c", {
        metavar: "code",
        help: "run code, without printing its value",
    });
    group.add_argument("-e", {
        metavar: "code",
        help: "run code and print the repr of its value, unless it is null or undefined",
    });
    // same levels and default as the web REPL's traceback verbosity
    // select: frames whose kind is at most this are shown (the first
    // frame always is)
    const verbosityKinds = Object.values(StackEntryKind).filter(
        (kind): kind is StackEntryKind => typeof kind === "number",
    );
    parser.add_argument("-v", "--error-verbosity", {
        type: "int",
        choices: verbosityKinds,
        default: StackEntryKind.MACRO_EXPANSION_RESULT,
        metavar: "N",
        help:
            "traceback verbosity: show frames up to " +
            verbosityKinds
                .map(
                    (kind) =>
                        `${kind} ${StackEntryKind[kind]
                            .toLowerCase()
                            .replaceAll("_", " ")}`,
                )
                .join(", ") +
            ` (default ${StackEntryKind.MACRO_EXPANSION_RESULT})`,
    });
    parser.add_argument("-V", "--version", {
        action: "version",
        version: `backolon ${version}`,
        help: "show the version and exit",
    });
    parser.add_argument("file", {
        nargs: "?",
        help: 'file to run, or "-" for standard input',
    });
    parser.add_argument("args", {
        nargs: argparse.REMAINDER,
        help: "arguments for the script",
    });
    // argparse's own default is argv.slice(1), which would take the
    // script path itself as the file; -h/--help, -V/--version, and bad
    // command lines exit inside parse_args (0, 0, and 2 respectively)
    const parsed = parser.parse_args<{
        c?: string;
        e?: string;
        error_verbosity: StackEntryKind;
        file?: string;
        args: string[];
    }>(process.argv.slice(2));
    const code = parsed.c ?? parsed.e;
    // with -c/-e there is no file, so what argparse put in "file" is
    // really the script's first argument
    const scriptArgs =
        code === undefined
            ? parsed.args
            : [parsed.file, ...parsed.args].filter(
                  (a): a is string => a !== undefined,
              );
    const argv0 =
        code !== undefined
            ? parsed.c !== undefined
                ? "-c"
                : "-e"
            : (parsed.file ?? "-");
    if (
        code === undefined &&
        (parsed.file === undefined || parsed.file === "-") &&
        scriptArgs.length === 0 &&
        process.stdin.isTTY
    ) {
        // no program and a terminal: reading stdin would just hang, and
        // there is no interactive REPL here (yet)
        process.stdout.write(parser.format_help());
        return 0;
    }

    const vm = new CliVM();
    vm.argv.push(argv0, ...scriptArgs);
    try {
        if (
            code === undefined &&
            parsed.file !== undefined &&
            parsed.file !== "-"
        ) {
            const url = pathToFileURL(resolve(parsed.file));
            const task = vm.startThread(url);
            while (!task.done) {
                if (task.isRunnable()) task.step();
                else await task.awaiting;
            }
            await vm.waitForAll();
        } else {
            const text = code ?? readFileSync(0, "utf8");
            // directoryless code gets a synthetic cli: URL as its module
            // id, so tracebacks say cli:-e:1:14, not a made-up file path
            // in the working directory; relative imports still resolve
            // against the working directory, via the module's baseURL
            const url = new URL(
                code === undefined ? "cli:stdin" : `cli:${argv0}`,
            );
            const baseURL = pathToFileURL(resolve(".") + "/");
            sources.set(url.href, text);
            const mod = vm.createAndCacheModule(url, null, baseURL);
            mod.reserve("__main__", true);
            const value = await vm.evalText(mod, url, text);
            await vm.waitForAll();
            if (
                parsed.e !== undefined &&
                value !== null &&
                value !== undefined
            ) {
                const shown = await vm.callAsync(
                    vm.builtins.get("repr"),
                    undefined,
                    [value],
                    mod,
                );
                process.stdout.write(shown + "\n");
            }
        }
        return 0;
    } catch (error) {
        process.stderr.write(formatError(error, parsed.error_verbosity) + "\n");
        return error instanceof KeyboardInterrupt ? 130 : 1;
    } finally {
        vm.close();
    }
};

process.exitCode = await main();

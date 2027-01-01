import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(import.meta.dir, "..", "src", "cli.ts");

const run = (args: string[], input = "", cwd?: string) => {
    const r = spawnSync("bun", [CLI, ...args], {
        input,
        cwd,
        encoding: "utf8",
        timeout: 30000,
    });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
};

describe("cli", () => {
    test("--help and --version", () => {
        const help = run(["--help"]);
        expect(help.status).toBe(0);
        expect(help.stdout).toContain("usage: backolon");
        expect(help.stdout).toContain("-c code");
        const version = run(["--version"]);
        expect(version.status).toBe(0);
        expect(version.stdout).toMatch(/^backolon \d/);
    }, 60000);

    test("-c runs without printing the value, -e prints its repr", () => {
        expect(run(["-c", "1 + 2"])).toEqual({
            status: 0,
            stdout: "",
            stderr: "",
        });
        expect(run(["-e", "1 + 2"]).stdout).toBe("3\n");
        expect(run(["-e", '"hi"']).stdout).toBe('"hi"\n');
        // null and undefined print nothing
        expect(run(["-e", "()"]).stdout).toBe("");
        expect(run(["-e", "void"]).stdout).toBe("");
        expect(run(["-c", 'print("hi", 1 + 2)']).stdout).toBe("hi 3\n");
    }, 60000);

    test("args after -c/-e are sys.argv, argv.0 is the flag", () => {
        const code = 'let sys = import "core:sys"; print(sys.argv)';
        expect(run(["-c", code, "a", "b c"]).stdout).toBe(
            '["-c", "a", "b c"]\n',
        );
        expect(run(["-e", code, "a"]).stdout).toContain('["-e", "a"]');
    }, 60000);

    test("stdin with no file, and with - plus args", () => {
        expect(run([], 'print("from stdin")\n').stdout).toBe("from stdin\n");
        const code = 'let sys = import "core:sys"; print(sys.argv)';
        expect(run(["-", "x"], code).stdout).toBe('["-", "x"]\n');
    }, 60000);

    test("a file runs as main, imports relative files, gets its args", () => {
        const dir = mkdtempSync(join(tmpdir(), "backolon-cli-"));
        writeFileSync(join(dir, "helper.bk"), "export let x = 41\n");
        writeFileSync(
            join(dir, "main.bk"),
            [
                'let sys = import "core:sys"',
                'let helper = import "./helper.bk"',
                "print(sys.argv, helper.x + 1, __main__)",
                'print(input("name? "))',
                "",
            ].join("\n"),
        );
        const r = run(["main.bk", "one", "two three"], "Ada\n", dir);
        expect(r.status).toBe(0);
        expect(r.stdout).toBe(
            '["main.bk", "one", "two three"] 42 true\nname? Ada\n',
        );
    }, 60000);

    test("input reads lines, EOF is null, unterminated last line counts", () => {
        const code = "print(input(), input())";
        expect(run(["-c", code], "Ada\nBob\n").stdout).toBe("Ada Bob\n");
        expect(run(["-c", code], "Ada").stdout).toBe("Ada ()\n");
        expect(run(["-c", code], "").stdout).toBe("() ()\n");
    }, 60000);

    test("errors print a traceback to stderr and exit 1", () => {
        const r = run(["-c", "let f = fn() throw ValueError::() end\nf()"]);
        expect(r.status).toBe(1);
        expect(r.stdout).toBe("");
        expect(r.stderr).toContain("ValueError");
        expect(r.stderr).toContain("at f ");
        expect(r.stderr).toContain("throw ValueError::()");
    }, 60000);

    test("missing import interpolates the module href", () => {
        const r = run(["-c", 'import "./nope.bk"']);
        expect(r.status).toBe(1);
        expect(r.stderr).toMatch(
            /ModuleNotFoundError: module .+?nope.bk not found/,
        );
        expect(r.stderr).not.toContain("{0");
        expect(r.stderr).not.toContain("Error2");
    }, 60000);

    test(".bk is not required", () => {
        const dir = mkdtempSync(join(tmpdir(), "bk_test_cli"));
        // a fuzzer crash file has no extension; it is still Backolon
        writeFileSync(
            join(dir, "crash-abc"),
            'print("crash file", __main__)\n',
        );
        expect(run(["crash-abc"], "", dir).stdout).toBe("crash file true\n");
        // the raw path wins over a .bk sibling, as the resolver yields it
        // first; without the raw file, the .bk sibling is found
        writeFileSync(join(dir, "both"), 'print("raw")\n');
        writeFileSync(join(dir, "both.bk"), 'print("bk")\n');
        expect(run(["both"], "", dir).stdout).toBe("raw\n");
        writeFileSync(join(dir, "only.bk"), 'print("only bk")\n');
        expect(run(["only"], "", dir).stdout).toBe("only bk\n");
        // imports of extensionless files too
        writeFileSync(join(dir, "helper"), "export let x = 7\n");
        writeFileSync(
            join(dir, "main.bk"),
            'let helper = import "./helper"\nprint(helper.x)\n',
        );
        expect(run(["main.bk"], "", dir).stdout).toBe("7\n");
        // a directory runs its index module
        mkdirSync(join(dir, "pkg"));
        writeFileSync(join(dir, "pkg", "index.bk"), 'print("index")\n');
        expect(run(["pkg"], "", dir).stdout).toBe("index\n");
        // .bk is only the suggested extension: an explicitly named
        // .txt file runs as main, and as an import
        writeFileSync(join(dir, "note.txt"), 'print("txt", __main__)\n');
        expect(run(["note.txt"], "", dir).stdout).toBe("txt true\n");
        writeFileSync(join(dir, "helper.txt"), "export let y = 8\n");
        writeFileSync(
            join(dir, "main2.bk"),
            'let helper = import "./helper.txt"\nprint(helper.y)\n',
        );
        expect(run(["main2.bk"], "", dir).stdout).toBe("8\n");
    }, 60000);

    test("--error-verbosity", () => {
        const code = "att m = 1";
        // default 2 (macro expansion result): call/next_expr frames,
        // which are parameter/control-flow kind, are hidden
        const dflt = run(["-c", code]);
        expect(dflt.stderr).toContain("at name ");
        expect(dflt.stderr).not.toContain("at call ");
        expect(dflt.stderr).not.toContain("at next_expr ");
        expect(run(["--error-verbosity", "2", "-c", code]).stderr).toBe(
            dflt.stderr,
        );
        // 4 shows everything, as the CLI did before the option existed
        const all = run(["--error-verbosity", "4", "-c", code]);
        expect(all.stderr).toContain("at call ");
        expect(all.stderr).toContain("at next_expr ");
        // 0 still always shows the first frame, even past the level
        const zero = run([
            "--error-verbosity",
            "0",
            "-c",
            "let f = fn() throw ValueError::() end\nf()",
        ]);
        expect(zero.stderr).toContain("throw ValueError::()");
        expect(zero.stderr).not.toContain("at f ");
        // bad levels are a bad command line; help documents the levels
        expect(run(["--error-verbosity", "9", "-c", "1"]).status).toBe(2);
        const help = run(["--help"]);
        expect(help.stdout).toContain("--error-verbosity N");
        expect(help.stdout).toContain("2 macro expansion result");
        expect(help.stdout).toContain("(default 2)");
        // after the file it is the script's argument, not the CLI's
        const dir = mkdtempSync(join(tmpdir(), "backolon-cli-"));
        writeFileSync(
            join(dir, "main.bk"),
            'let sys = import "core:sys"\nprint(sys.argv)\n',
        );
        expect(run(["main.bk", "--error-verbosity", "4"], "", dir).stdout).toBe(
            '["main.bk", "--error-verbosity", "4"]\n',
        );
    }, 60000);

    test("-c/-e/stdin locations are directoryless, imports use the cwd", () => {
        const dir = mkdtempSync(join(tmpdir(), "backolon-cli-"));
        writeFileSync(join(dir, "helper.bk"), "export let x = 41\n");
        // relative imports from -c code resolve against the cwd, even
        // though the code itself has no directory
        const imp = run(
            ["-c", 'let h = import "./helper.bk"\nprint(h.x + 1, __name__)'],
            "",
            dir,
        );
        expect(imp.status).toBe(0);
        expect(imp.stdout).toBe("42 cli:-c\n");
        // tracebacks name the synthetic cli: URL, not a file path in cwd
        const rec = run(["-e", "let f = fn() f() + f() end; f()"], "", dir);
        expect(rec.status).toBe(1);
        expect(rec.stderr).toContain("RecursionError");
        expect(rec.stderr).toContain("cli:-e:1:14");
        expect(rec.stderr).not.toContain("file://");
        expect(rec.stderr).not.toContain(dir);
        const stdin = run(["-"], "throw ValueError::()\n", dir);
        expect(stdin.status).toBe(1);
        expect(stdin.stderr).toContain("cli:stdin:1:1");
        expect(stdin.stderr).not.toContain("file://");
    }, 60000);

    test("traceback snippets come from the source registry", () => {
        // an error inside a builtin written in Backolon shows its line
        const builtin = run(["-c", 'print(abs("x"))']);
        expect(builtin.status).toBe(1);
        expect(builtin.stderr).toContain("core:builtins:");
        expect(builtin.stderr).toContain("x < 0 ? -x : x");
        // an error inside an eval() string shows that string's line
        const evaluated = run([
            "-c",
            'eval("let f = fn() throw ValueError::() end\\nf()")',
        ]);
        expect(evaluated.status).toBe(1);
        expect(evaluated.stderr).toMatch(/eval:\d+:2:1/);
        expect(evaluated.stderr).toContain("f()\n^^^");
        // invalid g.parse input points into the parsed text
        const parsed = run([
            "-c",
            'let g = import "core:grammar"\nprint(g.parse("1 +", "expr"))',
        ]);
        expect(parsed.status).toBe(1);
        expect(parsed.stderr).toContain(
            'SyntaxError: expected end of input, found "+"',
        );
        expect(parsed.stderr).toMatch(/grammar:\d+:1:3/);
        expect(parsed.stderr).toContain("1 +\n  ^");
        // and evaluating a g.parse tree keeps its source for tracebacks
        const tree = run([
            "-c",
            'let g = import "core:grammar"\nlet tree = g.parse(\'abs("x")\', "expr")\nprint(eval(tree))',
        ]);
        expect(tree.status).toBe(1);
        expect(tree.stderr).toMatch(/grammar:\d+:1:1/);
        expect(tree.stderr).toContain('abs("x")\n^^^^^^^^');
    }, 60000);

    test("bad command lines exit 2, missing file exits 1", () => {
        const unknown = run(["--nope"]);
        expect(unknown.status).toBe(2);
        expect(unknown.stderr).toContain("unrecognized arguments: --nope");
        expect(run(["-c"]).status).toBe(2);
        const missing = run(["no-such-file.bk"]);
        expect(missing.status).toBe(1);
        expect(missing.stderr).toMatch(/module .+? not found/);
    }, 60000);
});

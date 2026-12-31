import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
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

    test("bad command lines exit 2, missing file exits 1", () => {
        const unknown = run(["--nope"]);
        expect(unknown.status).toBe(2);
        expect(unknown.stderr).toContain("unrecognized arguments: --nope");
        expect(run(["-c"]).status).toBe(2);
        const missing = run(["no-such-file.bk"]);
        expect(missing.status).toBe(1);
        expect(missing.stderr).toContain("can't open file");
    }, 60000);
});

import packageJSON from "../../package.json" with { type: "json" };

/**
 * Bun macro - runs at transpile time and is replaced by what it returns, so
 * package.json is read by the transpiler and never embedded in the output.
 * Otherwise, importing package.json and reading only one field triggers it to
 * include the entire package.json in the output!
 */
export function getVersion(): string {
    return packageJSON.version;
}

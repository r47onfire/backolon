import Prism from "prismjs";
// Bundled common languages, in dependency order. The autoloader plugin
// would need a components path (CDN or copied files) and loads grammars
// asynchronously, which does not fit synchronous markdown rendering;
// this set is ~80KB minified and covers what docs notebooks fence.
import "prismjs/components/prism-markup";
import "prismjs/components/prism-css";
import "prismjs/components/prism-clike";
import "prismjs/components/prism-javascript";
import "prismjs/components/prism-typescript";
import "prismjs/components/prism-jsx";
import "prismjs/components/prism-tsx";
import "prismjs/components/prism-python";
import "prismjs/components/prism-json";
import "prismjs/components/prism-bash";
import "prismjs/components/prism-markdown";
import "prismjs/components/prism-yaml";
import "prismjs/components/prism-toml";
import "prismjs/components/prism-ini";
import "prismjs/components/prism-rust";
import "prismjs/components/prism-c";
import "prismjs/components/prism-cpp";
import "prismjs/components/prism-csharp";
import "prismjs/components/prism-java";
import "prismjs/components/prism-kotlin";
import "prismjs/components/prism-go";
import "prismjs/components/prism-sql";
import "prismjs/components/prism-regex";
import "prismjs/components/prism-diff";
import "prismjs/components/prism-markup-templating";
import "prismjs/components/prism-php";
import "prismjs/components/prism-ruby";
import "prismjs/components/prism-lua";
import "prismjs/components/prism-haskell";
import "prismjs/components/prism-swift";
import "prismjs/components/prism-latex";
import "prismjs/components/prism-docker";
import "prismjs/components/prism-git";
import "prismjs/components/prism-graphql";
import "prismjs/components/prism-powershell";

export { Prism };

/**
 * Highlight code with Prism, or undefined when the language is not in the
 * bundled set (caller falls back to plain escaped text). Aliases Prism
 * registers (js, py, sh, md, html, ...) work as fence info strings.
 */
export const highlightWithPrism = (
    code: string,
    lang: string,
): string | undefined => {
    const language = lang.trim().toLowerCase();
    const grammar = Prism.languages[language];
    if (!grammar || language === "plain" || language === "text")
        return undefined;
    return Prism.highlight(code, grammar, language);
};

/** Highlight markdown source itself, for the markdown cell editor. */
export const highlightMarkdownSource = (code: string): string =>
    highlightWithPrism(code, "markdown")!;

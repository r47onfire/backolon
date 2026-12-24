const g = globalThis as Record<string, any>;
const proc = g.process as
    | {
          platform?: string;
          arch?: string;
          env?: Record<string, string | undefined>;
          versions?: Record<string, string | undefined>;
      }
    | undefined;
const ua: string = g.navigator?.userAgent ?? "";

const browserHost =
    g.navigator && "brave" in g.navigator
        ? "brave"
        : /op(era|r)\//i.test(ua)
          ? "opera"
          : /edg\//i.test(ua)
            ? "edge"
            : /chrome\//i.test(ua)
              ? "chrome"
              : /firefox\//i.test(ua)
                ? "firefox"
                : /safari\//i.test(ua)
                  ? "safari"
                  : "unknown";

const host =
    typeof g.Deno === "object"
        ? "deno"
        : typeof g.Bun === "object"
          ? "bun"
          : typeof g.Netlify === "object"
            ? "netlify"
            : ua === "Cloudflare-Workers" ||
                typeof g.WebSocketPair === "function"
              ? "cf-worker"
              : proc?.versions?.electron
                ? "electron"
                : typeof g.__TAURI__ === "object" ||
                    typeof g.__TAURI_INTERNALS__ === "object"
                  ? "tauri"
                  : proc?.versions?.node
                    ? "node"
                    : browserHost;

const versionPattern: Record<string, RegExp> = {
    chrome: /chrom(?:e|ium)\/([\d.]+)/i,
    brave: /chrom(?:e|ium)\/([\d.]+)/i,
    firefox: /firefox\/([\d.]+)/i,
    edge: /edg\/([\d.]+)/i,
    safari: /version\/([\d.]+)/i,
    opera: /op(?:era|r)\/([\d.]+)/i,
};
const version =
    host === "deno"
        ? g.Deno?.version?.deno
        : host === "bun"
          ? proc?.versions?.bun
          : host === "electron"
            ? proc?.versions?.electron
            : host === "node"
              ? proc?.versions?.node
              : ua.match(versionPattern[host] ?? /$^/)?.[1];

const osFromPlatform = (platform: string | undefined) =>
    platform === "darwin" || platform === "macos"
        ? "macos"
        : platform === "win32" || platform === "windows"
          ? "windows"
          : platform === "linux" || platform === "android"
            ? platform
            : platform &&
                ["aix", "freebsd", "openbsd", "sunos", "illumos"].includes(
                    platform,
                )
              ? "unix"
              : "unknown";
// SteamOS reports itself as plain Linux everywhere except: the Steam
// client's UA names the Deck ("Valve Steam Gamepad [Steam Deck ...]"),
// and Steam sets SteamDeck=1 in the environment of games it launches on
// a Deck. A browser in Desktop Mode says nothing and stays "linux".
// (The env signal is gated on Linux: SteamDeck=1 is a common launch-
// option spoof on desktop Windows.)
const isSteamOS =
    /steamos|steam deck/i.test(ua) ||
    ((proc?.platform === "linux" || g.Deno?.build?.os === "linux") &&
        proc?.env?.SteamDeck === "1");
const os = isSteamOS
    ? "steamos"
    : host === "deno"
      ? osFromPlatform(g.Deno?.build?.os)
      : proc?.platform
        ? osFromPlatform(proc.platform)
        : /win/i.test(ua)
          ? "windows"
          : /ip(hone|[ao]d)|like mac/i.test(ua)
            ? "ios"
            : /mac/i.test(ua)
              ? "macos"
              : /android/i.test(ua)
                ? "android"
                : /x11|linux/i.test(ua)
                  ? "linux"
                  : "unknown";

// Engine by host where the host settles it. Tauri's engine is its
// webview's: WebView2 (Chromium) on Windows and Android, WKWebView on
// macOS/iOS, WebKitGTK on Linux. Unknown hosts fall through to feature
// probes: SpiderMonkey alone has uneval/InternalError, V8 alone has
// Error.prepareStackTrace (captureStackTrace is baseline now -- Safari
// has it -- so it proves nothing), and a webkit global means WebKit.
// (Bun fakes prepareStackTrace too, but bun is settled above.)
const runtime =
    host === "bun" || host === "safari"
        ? "jsc"
        : host === "firefox"
          ? "spidermonkey"
          : host === "tauri"
            ? ["windows", "android"].includes(os)
                ? "v8"
                : ["macos", "ios", "linux", "steamos"].includes(os)
                  ? "jsc"
                  : "unknown"
            : [
                    "node",
                    "deno",
                    "chrome",
                    "edge",
                    "opera",
                    "brave",
                    "electron",
                    "cf-worker",
                    "netlify",
                ].includes(host)
              ? "v8"
              : typeof g.uneval === "function" ||
                  typeof g.InternalError === "function"
                ? "spidermonkey"
                : g.Error && "prepareStackTrace" in g.Error
                  ? "v8"
                  : typeof g.webkit === "object"
                    ? "jsc"
                    : "unknown";

const archFromName = (arch: string | undefined) =>
    arch === "x64" || arch === "x86_64" || arch === "win64" || arch === "wow64"
        ? "x86_64"
        : arch === "ia32" ||
            arch === "x86" ||
            arch === "i686" ||
            arch === "win32"
          ? "x86"
          : arch === "arm64" || arch === "aarch64"
            ? "arm64"
            : arch?.startsWith("arm")
              ? "arm"
              : "unknown";
const archPattern = /(win|wow|x(86_)?)64|win32|(x|i6)86|aarch64|arm(64|v\d+)?/i;
// navigator.platform is frozen for compatibility ("Win32" on 64-bit
// Windows, "MacIntel" on Apple Silicon), so the UA wins and the platform
// string is only a fallback, minus its frozen spellings.
const navPlatform: string = g.navigator?.platform ?? "";
const uaArch =
    ua.match(archPattern)?.[0]?.toLowerCase() ??
    (/win32|macintel/i.test(navPlatform)
        ? undefined
        : navPlatform.match(archPattern)?.[0]?.toLowerCase());
const architecture =
    host === "deno"
        ? archFromName(g.Deno?.build?.arch)
        : proc?.arch
          ? archFromName(proc.arch)
          : archFromName(uaArch);

/**
 * The detected host information; see {@link PlatformInfo}. Computed once, at
 * import: a process does not change hosts. Each VM copies it (see
 * {@link BackolonVM.platform}), so a host patching its VM's copy does not affect
 * other VMs.
 */
export const detectedPlatform: PlatformInfo = {
    host,
    runtime,
    version,
    os,
    architecture,
};

/**
 * What the VM can say about the host it is running on. Detection is
 * best-effort, from globals, `process`, and the user agent; whatever the host
 * does not report is "unknown" (or, for `version`, undefined). This replaces
 * `@cross/runtime`: that package is only on JSR, whose synthesized package.json
 * has no `sideEffects: false`, so bundlers keep the whole module for the five
 * values below.
 */
export interface PlatformInfo {
    /**
     * The host name: "bun", "node", "deno", "firefox", "safari", "chrome",
     * "edge", "opera", "brave", "tauri", "electron", "cf-worker", "netlify", or
     * "unknown".
     */
    host: typeof host;
    /** The core Javascript engine: "v8", "jsc", "spidermonkey", or "unknown". */
    runtime: typeof runtime;
    /** The host's version, when the host reports one. */
    version: string | undefined;
    /**
     * The operating system: "windows", "macos", "linux", "steamos", "android",
     * "unix", "ios", or "unknown".
     */
    os: typeof os;
    /** The CPU architecture: "x86", "x86_64", "arm", "arm64", or "unknown". */
    architecture: typeof architecture;
}

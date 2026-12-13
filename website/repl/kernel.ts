import { isArray } from "lib0/array";
import {
    BackolonVM,
    Block,
    Context,
    Importer,
    IndexResolver,
    Lambda,
    Module,
    TaskGen,
} from "../../src";

/**
 * Output hooks, registered by the cell code (cells.tsx) at startup:
 * printhook/inputhook write into the running cell's output, which only the cell
 * code knows about. Injected to avoid a circular import.
 */
export const kernelHooks: {
    appendOutput: (text: string, className: string) => void;
    inlineInput: (label: string) => Promise<string | null>;
} = {
    appendOutput: () => {},
    inlineInput: () => Promise.resolve(null),
};

class ReplVM extends BackolonVM {
    constructor() {
        super(new Importer(new IndexResolver(), []));
    }
    *printhook(_ctx: Context, items: unknown[]): TaskGen<void> {
        kernelHooks.appendOutput(
            items
                .map((x) => (typeof x === "string" ? x : showValue(x)))
                .join(" ") + "\n",
            "stdout",
        );
    }
    *inputhook(_ctx: Context, prompt?: unknown): TaskGen<string> {
        // inline input box in the cell's output, frozen on submit like
        // everything else; the task parks on the promise until then
        const label =
            typeof prompt === "string" ? prompt : showValue(prompt ?? "");
        return yield kernelHooks.inlineInput(label);
    }
}

export const vm = new ReplVM();
export let replModule: Module;
/** Cell sources and results */
export let inArray: (string | null)[] = [null];
export let outArray: any[] = [null];
export const initializeModule = () => {
    replModule = vm.createAndCacheModule(new URL("repl:main"), null);
    inArray = [null];
    outArray = [null];
    replModule.reserve("In", inArray);
    replModule.reserve("Out", outArray);
};
initializeModule();

/** Source of every cell run, by the URL its code ran under, for tracebacks. */
export const sources = new Map<string, string>();

// Value display stub until #22

export const showValue = (value: unknown): string => {
    if (value === undefined) return "undefined";
    if (value === null) return "null";
    if (typeof value === "string") return JSON.stringify(value);
    if (isArray(value)) return `[${value.map(showValue).join(", ")}]`;
    if (value instanceof Map)
        return `%[${[...value].map(([k, v]) => `${showValue(k)}: ${showValue(v)}`).join(", ")}]`;
    if (value instanceof Set)
        return `%[${[...value].map(showValue).join(", ")}]`;
    if (value instanceof Module) return `<module ${value.id.href}>`;
    if (value instanceof Lambda)
        return `<fn${value.name ? " " + String(value.name) : ""}>`;
    if (value instanceof Block) return `<block>`;
    if (typeof value === "object") {
        const entries = Object.entries(value as Record<string, unknown>);
        if (entries.length)
            return `[${entries.map(([k, v]) => `${k}: ${showValue(v)}`).join(", ")}]`;
    }
    return String(value);
};

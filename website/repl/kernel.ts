import {
    BackolonVM,
    callValue,
    Context,
    Importer,
    IndexResolver,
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
    *printhook(ctx: Context, items: unknown[]): TaskGen<void> {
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
        kernelHooks.appendOutput(parts.join(" ") + "\n", "stdout");
    }
    *inputhook(ctx: Context, prompt?: unknown): TaskGen<string> {
        // inline input box in the cell's output, frozen on submit like
        // everything else; the task parks on the promise until then
        const label: string =
            typeof prompt === "string" || prompt === undefined
                ? (prompt ?? "")
                : yield* callValue(
                      ctx,
                      this.builtins.get("repr"),
                      undefined,
                      [prompt],
                      true,
                  );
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

/**
 * The display form of a cell result: repr() at top level, so shared and cyclic
 * structure gets datum labels. A value whose **repr** throws is shown by its
 * host string form rather than failing the cell.
 */
export const reprValue = async (value: unknown): Promise<string> => {
    try {
        return await vm.callAsync(
            vm.builtins.get("repr"),
            undefined,
            [value],
            replModule,
        );
    } catch {
        return String(value);
    }
};

import { openSync, writeSync, ftruncateSync } from "node:fs";
import { FUZZ_PARSE_OPTIONS, runSync } from "../utils";

// If we get killed by the OOM killer, save the culprit.
const lastInput = openSync("test/fuzz/last-input.txt", "w");
export const fuzz = (src: Buffer) => {
    ftruncateSync(lastInput, 0);
    writeSync(lastInput, src, 0, src.length, 0);
    runSync(src.toString(), true, FUZZ_PARSE_OPTIONS);
};

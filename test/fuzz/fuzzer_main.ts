import { openSync, writeSync, ftruncateSync } from "node:fs";
import { FUZZ_MAX_INPUT_SIZE, FUZZ_PARSE_OPTIONS, runSync } from "../utils";

// If we get killed by the OOM killer, save the culprit.
const lastInput = openSync("test/fuzz/last-input.txt", "w");
export const fuzz = (src: Buffer) => {
    // Reject oversized inputs before the write-ahead and before parsing:
    // returning records no coverage and throws nothing, so jsfuzz neither
    // counts a crash nor keeps the mutant. See FUZZ_MAX_INPUT_SIZE.
    if (src.length > FUZZ_MAX_INPUT_SIZE) return;
    ftruncateSync(lastInput, 0);
    writeSync(lastInput, src, 0, src.length, 0);
    runSync(src.toString(), true, FUZZ_PARSE_OPTIONS);
};

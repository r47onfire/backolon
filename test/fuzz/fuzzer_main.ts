import { FUZZ_PARSE_OPTIONS, runSync } from "../utils";
export const fuzz = (src: Buffer) => {
    runSync(src.toString(), true, FUZZ_PARSE_OPTIONS);
};

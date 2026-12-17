import { FUZZ_PARSE_OPTIONS, runSync } from "../utils";
const stdin = process.argv[2]!;
console.log({ stdin });
runSync(stdin, false, FUZZ_PARSE_OPTIONS);

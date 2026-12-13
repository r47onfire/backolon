import { runSync } from "./fuzzer_entrypoint";
const stdin = process.argv[2]!;
console.log({ stdin });
runSync(stdin);

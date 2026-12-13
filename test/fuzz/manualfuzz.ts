import { runSync } from "../utils";
const stdin = process.argv[2]!;
console.log({ stdin });
runSync(stdin);

import { runSync } from "../utils";
export const fuzz = (src: Buffer) => {
    runSync(src.toString(), true);
};

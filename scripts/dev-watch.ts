import { watch } from "fs";
import { spawn } from "child_process";

let timer: ReturnType<typeof setTimeout> | undefined;
let building = false;
let queued = false;

function build() {
    if (building) {
        queued = true;
        return;
    }
    building = true;
    const child = spawn("bun", ["run", "build:website"], { stdio: "inherit" });
    let settled = false;
    const settle = () => {
        if (settled) return;
        settled = true;
        building = false;
        if (queued) {
            queued = false;
            build();
        }
    };
    child.on("exit", settle);
    child.on("error", settle);
}

for (const dir of ["src", "website", "scripts", "guides"])
    watch(dir, { recursive: true }, () => {
        clearTimeout(timer);
        timer = setTimeout(build, 100);
    });
build();

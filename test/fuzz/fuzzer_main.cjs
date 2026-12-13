// Nebula uses Uint8Array.toBase64, which Node doesn't have yet
Uint8Array.prototype.toBase64 ??= function () {
    return Buffer.from(this).toString("base64");
};
const { runSync } = require("../../dist/fuzzer_entrypoint.cjs");
module.exports.fuzz = function fuzz(src) {
    runSync(src.toString(), true);
};

const { runSync } = require("../utils");
module.exports.fuzz = (src: Buffer) => {
    runSync(src.toString(), true);
};

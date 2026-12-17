/** @module backolon */
// Importing Backolon installs the monkey patches (Number.prototype.__add__
// and friends); this explicit import is what keeps a bundler from
// tree-shaking them away -- see also "sideEffects" in package.json.
import "./obj/monkey";
export * from "./doc";
export * from "./errors";
export * from "./highlight";
export * from "./obj";
export * from "./parse";
export * from "./runtime";
export * from "./utils";

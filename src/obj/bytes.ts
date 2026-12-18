import { min } from "lib0/math";
import { Documented } from "../doc";
import { OverflowError } from "../errors/classes";
import { prototypeDefaults } from "../utils";
import { Builtin, NO_ARGS_SIG, ONE_ARG_SIG } from "./builtin_function";

// Lookup table to make bytes repr use less memory when strings are in rope mode.
const HEX = Array.from(
    { length: 256 },
    (_, byte) => `0x${byte.toString(16).padStart(2, "0")}`,
);

/**
 * `bytes`: an immutable-ish byte string, a Uint8Array subclass. Construct with
 * `bytes::("text")` (UTF-8), `bytes::([104, 105])`, `bytes::(iterable)`, or
 * `bytes::(length)` for zero bytes.
 */
export class Bytes extends Uint8Array implements Documented {
    // The class itself is the documented `bytes` member, so the docstring
    // lives on the class (static); the prototype copy below is for instances.
    static __doc__ = `A byte string (a Uint8Array). Construct with ''bytes::("text")'' (UTF-8), ''bytes::([104, 105])'', any iterable of byte values, or ''bytes::(length)'' for zero bytes. Index with ''.0'', length with ''#b''.
.class
..param {string | iterable | number} [source] - text, byte values, or a length`;
    constructor(source?: string | number | Iterable<number> | ArrayBufferLike) {
        // capped like string repetition: bytes::(huge) is one operation
        // no loop audit can see inside, and it allocates the full length
        if (
            (typeof source === "number" && source > 2 ** 27) ||
            (typeof source === "string" && source.length > 2 ** 27)
        )
            throw new OverflowError("backolon.operator.result_too_big");
        if (typeof source === "string") super(new TextEncoder().encode(source));
        else if (typeof source === "number") super(source);
        else if (source === undefined) super(0);
        else if (ArrayBuffer.isView(source))
            super(
                new Uint8Array(
                    source.buffer,
                    source.byteOffset,
                    source.byteLength,
                ),
            );
        else super(source as Iterable<number>);
    }
    declare __repr__: Builtin<typeof NO_ARGS_SIG, string>;
    declare __str__: Builtin<typeof NO_ARGS_SIG, string>;
    declare __len__: Builtin<typeof NO_ARGS_SIG, number>;
    declare __eq__: Builtin<typeof ONE_ARG_SIG, boolean>;
    declare __contains__: Builtin<typeof ONE_ARG_SIG, boolean>;
    declare __doc__: string;
    static {
        prototypeDefaults(this, {
            __repr__: new Builtin(function* (this: Bytes, ctx) {
                if (this.length >= 16384)
                    ctx.task.vm.emit("allocation_check", this.length * 6);
                // efficient encoding of huge byte arrays by putting the strings in rope mode
                const parts: string[] = [];
                for (let start = 0; start < this.length; start += 8192) {
                    const chunk: string[] = [];
                    const end = min(start + 8192, this.length);
                    for (let i = start; i < end; i++)
                        chunk.push(HEX[this[i]!]!);
                    parts.push(chunk.join(", "));
                }
                return `bytes([${parts.join(", ")}])`;
            }, NO_ARGS_SIG),
            __str__: new Builtin(function* (this: Bytes, ctx) {
                if (this.length >= 65536)
                    ctx.task.vm.emit("allocation_check", this.length);
                return new TextDecoder().decode(this);
            }, NO_ARGS_SIG),
            __len__: new Builtin(function* (this: Bytes) {
                return this.length;
            }, NO_ARGS_SIG),
            __eq__: new Builtin(function* (this: Bytes, _ctx, other: any) {
                return (
                    other instanceof Uint8Array &&
                    other.length === this.length &&
                    this.every((byte, i) => byte === other[i])
                );
            }, ONE_ARG_SIG),
            __contains__: new Builtin(function* (this: Bytes, _ctx, what: any) {
                return typeof what === "number" && this.includes(what);
            }, ONE_ARG_SIG),
            __doc__: this.__doc__,
        });
    }
}

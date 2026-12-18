import { Builtin, ONE_ARG_SIG } from "../../../obj/builtin_function";
import type { Callable } from "../../../obj/protocol";
import { getVersion } from "../../version.macro" with { type: "macro" };
import type { BackolonVM } from "../../vm";
import { moduleHelper } from "../moduleHelper";

/** `sys.add_audit_hook(hook)`: see {@link BackolonVM.addAuditHook}. */
export const addAuditHookBuiltin = new Builtin(
    (ctx, hook) => {
        ctx.task.vm.addAuditHook(hook as Callable<any, any>);
    },
    ONE_ARG_SIG,
    `Register a function as an audit hook.
The hook is called synchronously, as ''hook(event, payload)'', on every audit event: operations that reach outside the sandbox, such as reading or writing a host object's properties (''object_get_prop'', ''object_set_prop'', ''object_del_prop''), calling or constructing JavaScript functions (''call_js_function'', ''construct_js_function''), loop iterations (''loop_check''; payload is the iteration count), and tail calls (''tail_call_check''; payload is the depth within the current tail-call chain, so a hook can bound tail recursion the way ''loop_check'' bounds loops), and large allocations (''allocation_check''; payload is the estimated size in bytes of a result about to be allocated, so a hook can bound total memory).
Registering a hook is itself audited (the ''add_audit_hook'' event).
Hooks are not re-entered while they run.
.func add_audit_hook(hook)
..param {function} hook - called with the event name and payload on every audit event
...throws any - throw an error to cancel the operation
..returns {undefined}`,
);

/** `sys.audit(event, args)`: see {@link BackolonVM.emit}. */
export const raiseAuditEventBuiltin = new Builtin(
    (ctx, event: any, args: any[]) => {
        ctx.task.vm.emit(event, ...args);
    },
    {
        head: ["event"] as const,
        tail: [] as const,
        posRest: "args",
        byName: {
            event: { kind: "normal" },
            args: { kind: "normal" },
        },
    },
    `Raise an audit event, as if the operation it names were happening.
Every registered audit hook is called with the event name and payload.
See [[add_audit_hook]].
.func audit(event, ...args)
..param {string} event - the event name
..param ...args - the event payload items, passed to the hooks
..returns {undefined}`,
);

/** The version of this Backolon implementation. */
const VERSION = getVersion();

const byteorder =
    new Uint8Array(new Uint16Array([0x0102]).buffer)[0] === 0x02
        ? "little"
        : "big";
export const createSysModule = (vm: BackolonVM) => {
    const host = vm.hostInfo();
    const features = new Set(
        ["backolon", host.runtime, host.platform, host.arch].filter(
            (name) => name !== "unknown",
        ),
    );
    return moduleHelper(
        vm,
        "core:sys",
        {
            modules: vm.modules,
            add_audit_hook: addAuditHookBuiltin,
            audit: raiseAuditEventBuiltin,
            implementation: Object.freeze({
                name: "backolon",
                version: VERSION,
            }),
            platform: host.platform,
            byteorder,
            features,
        },
        {
            modules: `The live registry of loaded modules, keyed by module URL.
Importing a module adds it here; the builtins module and this module are already in it.
.value {Record<string, Module>}`,
            implementation: `What is running this code.
.value {object}
..prop {string} name - the implementation's name, "backolon"
..prop {string} version - the implementation's version`,
            platform: `The host platform, as the host reports it: for example "linux", "darwin", or "win32".
"unknown" when the host does not say, as in a browser.
.value {string}`,
            byteorder: `The host's byte order: "little" or "big".
.value {string}`,
            features: `A set of trait names describing this implementation and its host: the implementation, runtime, platform, and architecture, omitting whatever the host does not report.
Test for a trait with ''in'' or ''has'', as in ''sys.features has "linux"''.
.value {[[Set#core:builtins.__grammar__.rich_collection]]<string>}`,
        },
    );
};

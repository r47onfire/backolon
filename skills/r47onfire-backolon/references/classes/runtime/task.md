# Classes

## runtime

### `Task`
*extends `EventDispatcher<TaskEvents>`*
```ts
constructor(vm: BackolonVM, id: string, priority: number): Task
```
**Properties:**
- `gen: TaskGen<any>`
- `vm: BackolonVM`
- `id: string`
- `priority: number`
- `done: boolean` — Whether the task's generator has returned or thrown.
- `cooperative: boolean` — Cooperative tasks yield a resolved promise every few thousand evals, so
the host driving them (the REPL) stays responsive and can interrupt a
runaway loop. Off by default: synchronous drivers treat any yield as an
async error.
- `result: any` — The task's return value, once it has finished.
- `awaiting: Promise<void> | undefined` — Resolves once the promise the task is currently parked on has settled;
`undefined` while the task is not parked (which only occurs if you're
driving the task manually).
**Methods:**
- `isRunnable(): boolean` — Whether the task can be stepped right now: not finished, not parked.
- `step(): void` — Advance the task by one step: resume its generator, delivering the
settlement of the promise it last yielded, and run it until it yields its
next promise or finishes. Finishing records result and emits the
task's `finish` event with the return value; an error escaping the
generator emits `error` and is rethrown. Does nothing if the task is done
or still parked on a promise.
- `interrupt(error: unknown): void` — Throw `error` into the generator at its next step.
- `sync(): void` — Throw an error _into_ the generator, if the generator is supposed to be
sync and yielded instead.
- `eval(form: CSTNode<any>, ctx: Context, wrappers: readonly WrapperClass[]): TaskGen<any>` — Evaluate a form: call its grammar entry's run handler through
callValue, then unwrap the result on the way out. A value
carrying an `__unwrap__` method is a wrapper; unless it is an instance of
one of the wrapper classes the caller is prepared to receive, it is
replaced by its unwrapped value.

A handler may instead return a TailCall: a form that merely
forwards another form's value (a parenthesized form, a sequence's last
form), or a lambda invocation forwarding its body. The tail call is
handled inline here -- evaluation restarts on the wrapped form -- so a
chain of them (a tail-recursive call, say) runs in a loop instead of
nesting an eval per link.

A lambda invocation's TailCall carries its return token, and this loop
collects the tokens of every invocation it trampolines: a `return` for
any of them ends the whole trampoline with the returned value, which is
exactly the value of the outermost of those calls. A return for an
invocation this loop did not trampoline (an outer function's, reached
through a nested evaluation) propagates, running whatever
`finally`/`with` cleanup lies between.

Whitelisting follows the lambda boundary: a forwarding form keeps this
call's whitelist, so a wrapper the inner form produces reaches the
original caller, but a lambda body is evaluated whitelisting only
MacroWrapper (a body result that is a reference or a let is read, not
handed to whoever called the function). A MacroWrapper the body produces
is then subject to the original whitelist again, expanding in the
original caller's environment.
- `on<N>(name: N, action: (arg: TaskEvents[N]) => void): EventSubscriptionController<unknown>` — Subscribes action to the named event; returns the subscription controller
(pause/stop/owner). Returning STOP_EVENT from action also
unsubscribes it.
- `onF<N>(name: N, filter: TaskEvents[N] extends [X, any] ? X | X[] : never, action: TaskEvents[N] extends [any, Y] ? EventCallback<Y> : never): EventSubscriptionController<unknown>` — Like on, for events whose argument is a [key, payload] pair: action
receives the payload only when key equals filter (or is included in it,
if filter is an array).
- `onP<N>(name: N, predicate: TaskEvents[N] extends [X, any] ? (x: X) => boolean : never, action: TaskEvents[N] extends [any, Y] ? EventCallback<Y> : never): EventSubscriptionController<unknown>` — Like on, for events whose argument is a [key, payload] pair: action
receives the payload only when predicate(key) is true.
- `once<N>(name: N, action: (arg: TaskEvents[N]) => void): EventSubscriptionController<unknown>` — Subscribes action to the named event for a single firing; returns the
subscription controller.
- `next<N>(name: N): Promise<TaskEvents[N]>` — A promise resolving with the argument of the next (unpaused) firing of
the named event.
- `emit<N>(name: N & (TaskEvents[N] extends void ? N : never)): void` — Fires the named event with arg (omitted for void events), calling its
handlers in subscription order.
- `off(name: keyof TaskEvents): void` — Removes all the handlers for a given event name
- `clear(): void` — Removes the handlers for every event
- `numListeners(name: keyof TaskEvents): number` — How many handlers are subscribed to the named event.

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
form). The tail call is handled inline here -- evaluation restarts on the
wrapped form, with this call's whitelist unchanged -- so a wrapper the
inner form produces reaches the original caller instead of being
unexpectedly unwrapped on the way through.
- `on<N>(name: N, action: (arg: TaskEvents[N]) => void): EventSubscriptionController<unknown>`
- `onF<N>(name: N, filter: TaskEvents[N] extends [X, any] ? X | X[] : never, action: TaskEvents[N] extends [any, Y] ? EventCallback<Y> : never): EventSubscriptionController<unknown>`
- `onP<N>(name: N, predicate: TaskEvents[N] extends [X, any] ? (x: X) => boolean : never, action: TaskEvents[N] extends [any, Y] ? EventCallback<Y> : never): EventSubscriptionController<unknown>`
- `once<N>(name: N, action: (arg: TaskEvents[N]) => void): EventSubscriptionController<unknown>`
- `next<N>(name: N): Promise<TaskEvents[N]>`
- `emit<N>(name: N & (TaskEvents[N] extends void ? N : never)): void`
- `off(name: keyof TaskEvents): void` — Removes all the handlers for a given event name
- `clear(): void` — Removes the handlers for every event
- `numListeners(name: keyof TaskEvents): number`

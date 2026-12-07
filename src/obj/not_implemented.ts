import { NotImplementedError } from "../errors/classes";
import type { Context, TaskGen } from "../runtime";
import { handleError } from "../runtime/trycatch";

export let NotImplemented: NotImplementedType;
class NotImplementedType {
    constructor() {
        return NotImplemented ?? this;
    }
    *__bool__(ctx: Context): TaskGen<void> {
        return yield* handleError(
            ctx,
            new NotImplementedError("backolon.eval.not_implemented_truthiness"),
        );
    }
}
NotImplemented = new NotImplementedType();

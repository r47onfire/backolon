import { BackolonErrorMessageKey } from "../errors";
import { BTypeError } from "../errors/classes";
import type { Context, TaskGen } from "../runtime";
import { handleError } from "../runtime/trycatch";
import { Boring } from "./protocol";

/** A value with no truth value: testing it is an error. */
export abstract class NoTruthValue implements Boring {
    protected abstract errorKey: BackolonErrorMessageKey;
    *__bool__(ctx: Context): TaskGen<boolean> {
        return yield* handleError(ctx, new BTypeError(this.errorKey, []));
    }
    __boring__ = true;
}

export let Ellipsis: EllipsisType;
export class EllipsisType extends NoTruthValue {
    errorKey = "backolon.eval.ellipsis_truthiness" as const;
    constructor() {
        super();
        return Ellipsis ?? this;
    }
}
Ellipsis = new EllipsisType();

export let NotImplemented: NotImplementedType;
class NotImplementedType extends NoTruthValue {
    errorKey = "backolon.eval.not_implemented_truthiness" as const;
    constructor() {
        super();
        return NotImplemented ?? this;
    }
}
NotImplemented = new NotImplementedType();

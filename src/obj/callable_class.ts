/**
 * Callable hack from https://stackoverflow.com/a/78553691. Subclasses of this
 * are actually functions, so `typeof instance === "function"`.
 */
export abstract class CallableClass extends class {
    constructor(self: object) {
        return self;
    }
} {
    constructor() {
        const self = function (this: any, ...args: any[]) {
            if (new.target) return self.__construct(...args);
            return self.__invoke(...args);
        } as any as CallableClass;
        Reflect.setPrototypeOf(self, new.target.prototype);
        // save a little memory
        Reflect.deleteProperty(self, "name");
        Reflect.deleteProperty(self, "length");
        super(self);
    }

    /** Called when the object is invoked as a function (i.e. `this(...)`) */
    abstract __invoke(...args: any[]): any;
    /**
     * Called when the object is invoked as a class constructor (i.e. `new
     * this(...)`)
     */
    abstract __construct(...args: any[]): any;
    /**
     * "Private" kludge to prevent stuff that tests for typeof=="function" and
     * automatically `.bind()`s it to its owner from breaking.
     */
    private bind(): this {
        return this;
    }
}

/** Special error that represents a non-local control flow action. */
export class Signal extends Error {
    constructor(readonly tag: symbol) {
        super();
    }
}

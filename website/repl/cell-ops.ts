import { clamp } from "@r47onfire/game-math";

/** Insert item at index (clamped), returning the index used. */
export const insertAt = <T>(list: T[], index: number, item: T): number => {
    const at = Math.max(0, Math.min(index, list.length));
    list.splice(at, 0, item);
    return at;
};

/** Remove and return the item at index, or undefined if out of range. */
export const removeAt = <T>(list: T[], index: number): T | undefined =>
    index >= 0 && index < list.length ? list.splice(index, 1)[0] : undefined;

/**
 * Move the item at index one step in direction (-1 up, +1 down). Returns the
 * new index, or the old one if the move would leave the list.
 */
export const moveBy = <T>(
    list: T[],
    index: number,
    direction: -1 | 1,
): number => {
    const target = index + direction;
    if (
        index < 0 ||
        index >= list.length ||
        target < 0 ||
        target >= list.length
    )
        return index;
    const [item] = list.splice(index, 1);
    list.splice(target, 0, item!);
    return target;
};

/** Indices of a run range, inclusive at both ends, in run order. */
export const runRangeIndices = (
    length: number,
    from: number,
    to: number,
): number[] => {
    if (length === 0) return [];
    const start = clamp(from, 0, length - 1);
    const end = clamp(to, 0, length - 1);
    const indices: number[] = [];
    for (let i = start; i <= end; i++) indices.push(i);
    return indices;
};

/**
 * In.N numbering: markdown cells are unnumbered (null), code cells are numbered
 * by position among code cells, so In/Out stay coherent when prose is
 * interleaved.
 */
export const codeCellNumbers = (
    cellTypes: readonly string[],
): (number | null)[] => {
    let next = 0;
    return cellTypes.map((type) => (type === "code" ? ++next : null));
};

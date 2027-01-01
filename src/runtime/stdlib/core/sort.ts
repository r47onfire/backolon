import type { BackolonVM } from "../../vm";
import { bkBody } from "../bkBody";
import { moduleHelper } from "../moduleHelper";
// @ts-expect-error
import * as sortBk from "./sort.bk";

/**
 * The `core:sort` module: mergesort, insertion_sort, heapsort, and quicksort,
 * written in Backolon in sort.bk. This file is only the shim that embeds it.
 */
export const createSortModule = (vm: BackolonVM) =>
    moduleHelper(
        vm,
        "core:sort",
        {},
        {},
        typeof sortBk.default !== "string"
            ? [sortBk.ast, sortBk.source]
            : bkBody(sortBk.default, "core:sort"),
    );

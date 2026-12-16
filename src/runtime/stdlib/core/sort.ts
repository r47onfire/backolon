import type { BackolonVM } from "../../vm";
import { bkBody, moduleHelper } from "../moduleHelper";
// @ts-expect-error
import sortAst from "./sort.bk";

/**
 * The `core:sort` module: mergesort, insertion_sort, heapsort, and quicksort,
 * written in Backolon in sort.bk. This file is only the shim that embeds it.
 */
export const createSortModule = (vm: BackolonVM) =>
    moduleHelper(vm, "core:sort", {}, {}, bkBody(sortAst, "core:sort/sort.bk"));

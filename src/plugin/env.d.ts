import { CSTNode } from "@r47onfire/nebula";

declare module "*.bk" {
    /** The condensed CST of the `.bk` file. */
    export const ast: () => CSTNode<any>;
    /** The original text of the `.bk` file. */
    export const source: () => string;
    export default ast;
}

import { CSTNode } from "@r47onfire/nebula";

declare module "*.bk" {
    export const module: CSTNode<any>;
    /** The original text of the `.bk` file. */
    export const source: string;
    export default module;
}

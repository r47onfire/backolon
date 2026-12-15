import { get } from "vanilla";
import { highlightToHTML } from "../src";

get("#sad")!.innerHTML = highlightToHTML(
    `## The page you asked for
import "${window.location.href}"
## => ModuleNotFoundError: no such module`,
);

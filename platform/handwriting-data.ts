// The build supplies WOFF2 subsets to the isolated PNG renderers. The web
// and desktop editors import the same data as a separate, deferred module.
import type {Hand} from "./handwriting.ts";
declare const __HANDWRITING__:Readonly<Record<Hand|"chinese"|"license",string>>;
export default typeof __HANDWRITING__==="undefined"?undefined:__HANDWRITING__;

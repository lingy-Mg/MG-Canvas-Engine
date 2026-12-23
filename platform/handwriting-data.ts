// The build supplies WOFF2 subsets to the isolated PNG renderers. The web
// and desktop editors import the same data as a separate, deferred module.
export type WritingPack=Readonly<{draft:string;chinese:string;license:string;journal?:string;script?:string}>;
declare const __HANDWRITING__:WritingPack;
export default typeof __HANDWRITING__==="undefined"?undefined:__HANDWRITING__;

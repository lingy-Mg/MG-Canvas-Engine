import type {Interaction} from "../core/interactions.ts";
import type {Lookup} from "./interaction-values.ts";
import {compileScript,type Inputs,type Program} from "./interaction-script.ts";
import {resolveAppSource} from "./interaction-linker.ts";
export {programOrigin} from "./interaction-source.ts";
export {moduleLinks,libraryReferences,resolveAppSource} from "./interaction-linker.ts";

type Available=(id:string)=>boolean;
export function compileComponentScript(c:Interaction,inputs:Inputs,get:Lookup,available?:Available){
  const link=resolveAppSource(c,get,available);
  return compileScript(link.source,inputs,c.version===2,link);
}

/** Recheck transitive locks and source changes before reusing any running plan. */
export function verifyAppLinks(c:Interaction,program:Program,get:Lookup,available:Available){
  if(!program.dependencies&&!/\b(?:instance|use)\b/.test(c.script??""))return;
  const next=resolveAppSource(c,get,available);
  if(!next.dependencies.length&&!program.dependencies&&!next.libraries?.length)return;
  if(next.source!==program.linkedSource||JSON.stringify(next.dependencies)!==JSON.stringify(program.dependencies)||
     JSON.stringify(next.libraries)!==JSON.stringify(program.libraries)||
     JSON.stringify(next.origins)!==JSON.stringify(program.origins))
    throw new Error("共享来源已更改，请重新启动应用");
}

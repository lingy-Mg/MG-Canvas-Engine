import {runScript,compileScript} from "../features/interaction-script.ts";
import type {Inputs,ScriptLink} from "../features/interaction-script.ts";
self.onmessage=({data}:{data:{source:string;inputs:Inputs;checkOnly:boolean;programs?:{source:string;inputs:Inputs;extended?:boolean;link?:ScriptLink}[]}})=>{
  try{
    if(Array.isArray(data.programs)){
      self.postMessage({plans:data.programs.map(({source,inputs,extended,link})=>compileScript(source,inputs,extended,link))});return;
    }
    self.postMessage({intents:runScript(data.source,data.inputs,data.checkOnly)});
  }catch(error){self.postMessage({error:(error as Error).message.slice(0,480),
    ...(error instanceof Error&&"scriptOrigin" in error&&{scriptOrigin:error.scriptOrigin})});}
};

import {runScript,compileScript} from "../features/interaction-script.ts";
import type {Inputs} from "../features/interaction-script.ts";
self.onmessage=({data}:{data:{source:string;inputs:Inputs;checkOnly:boolean;programs?:{source:string;inputs:Inputs}[]}})=>{
  try{
    if(Array.isArray(data.programs)){
      self.postMessage({plans:data.programs.map(({source,inputs})=>compileScript(source,inputs))});return;
    }
    self.postMessage({intents:runScript(data.source,data.inputs,data.checkOnly)});
  }catch(error){self.postMessage({error:(error as Error).message.slice(0,480)});}
};

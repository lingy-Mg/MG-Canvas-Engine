import {runScript} from "../features/interaction-script.ts";
import type {Inputs} from "../features/interaction-script.ts";
self.onmessage=({data}:{data:{source:string;inputs:Inputs;checkOnly:boolean}})=>{
  try{
    self.postMessage({intents:runScript(data.source,data.inputs,data.checkOnly)});
  }catch(error){self.postMessage({error:(error as Error).message.slice(0,480)});}
};

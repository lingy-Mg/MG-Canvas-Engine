import { renderSelfTest } from "./desktop-self-test.ts";
import "../platform/cli-formulas.ts";
import { renderPngFailure } from "./png-render.ts";
import { renderCliPng } from "./cli-png.ts";
import {runDiskTool} from "./desktop-disk-tools.ts";
import {CommandError} from "../features/board-commands.ts";
import {DocumentValidationError} from "../core/document.ts";

async function readInput(path:string) {
  const response=await fetch(path,{cache:"no-store"});
  if(!response.ok)throw new Error("Unable to read the PNG render input");
  return response.text();
}

async function render() {
  let body:Blob;
  let disk=false;
  try{
    const options=JSON.parse(await readInput("/options"));
    disk=typeof options.diskCommand==="string";
    if(disk){
      const response=["new","tools"].includes(options.diskCommand)?undefined:await fetch("/project",{cache:"no-store"});
      if(response&&!response.ok)throw new Error("Unable to read the project");
      const input=response?new Uint8Array(await response.arrayBuffer()):new Uint8Array();
      const {report,output}=await runDiskTool(options.diskCommand,options,input,async index=>{
        const asset=await fetch("/image/"+index,{cache:"no-store"});
        if(!asset.ok)throw new CommandError("IO","Unable to read local asset bytes for operation "+index);
        return new Uint8Array(await asset.arrayBuffer());
      });
      const metadata=new Blob([JSON.stringify({ok:true,...report})]);
      if(metadata.size>=8*1024*1024)throw new CommandError("TOO_LARGE","Request a narrower set of IDs or a smaller outline page");
      body=new Blob([metadata,"\n",output??new Blob()]);
    }else{
      const canvas=document.getElementById("png-canvas") as HTMLCanvasElement;
      const {png,metadata}=options?.selfTest===true
        ? await renderSelfTest(canvas)
        : await renderCliPng(canvas,await readInput("/project"),options);
      body=new Blob([JSON.stringify({ok:true,...metadata,networkRequests:0}),"\n",png],{type:"application/octet-stream"});
    }
  }catch(error){
    const issues=error instanceof DocumentValidationError?error.issues.slice(0,100):undefined;
    const failure=disk?{ok:false,code:error instanceof CommandError?error.code:"INVALID",message:issues
      ?issues.map(issue=>issue.path+": "+issue.message).join("; ")
      :error instanceof Error?error.message:String(error),issues,issueCount:error instanceof DocumentValidationError?error.issues.length:undefined,
      path:error instanceof CommandError?error.path:issues?.[0]?.path,
      operationIndex:error instanceof CommandError?error.operationIndex:undefined}:renderPngFailure(error);
    body=new Blob([JSON.stringify(failure),"\n"],{type:"application/octet-stream"});
  }
  await fetch("/result",{method:"POST",body});
}
void render();

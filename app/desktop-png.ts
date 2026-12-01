import { renderSelfTest } from "./desktop-self-test.ts";
import { renderPng, renderPngFailure } from "./png-render.ts";
import {runDiskTool} from "./desktop-disk-tools.ts";
import {CommandError} from "../features/board-commands.ts";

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
      const {report,output}=await runDiskTool(options.diskCommand,options,input);
      const metadata=new Blob([JSON.stringify({ok:true,...report})]);
      if(metadata.size>=8*1024*1024)throw new CommandError("TOO_LARGE","Request a narrower set of IDs or a smaller outline page");
      body=new Blob([metadata,"\n",output??new Blob()]);
    }else{
      const canvas=document.getElementById("png-canvas") as HTMLCanvasElement;
      const {png,metadata}=options?.selfTest===true
        ? await renderSelfTest(canvas)
        : await renderPng(canvas,await readInput("/project"),options);
      body=new Blob([JSON.stringify({ok:true,...metadata,networkRequests:0}),"\n",png],{type:"application/octet-stream"});
    }
  }catch(error){
    const failure=disk?{ok:false,code:error instanceof CommandError?error.code:"INVALID",message:error instanceof Error?error.message:String(error),
      operationIndex:error instanceof CommandError?error.operationIndex:undefined}:renderPngFailure(error);
    body=new Blob([JSON.stringify(failure),"\n"],{type:"application/octet-stream"});
  }
  await fetch("/result",{method:"POST",body});
}
void render();

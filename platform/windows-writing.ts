import {invoke} from "@tauri-apps/api/core";
import {encodeBase64} from "./project.ts";
import type {Hand,Handwriting} from "./handwriting.ts";

declare const __WINDOWS_WRITING__:"editor"|"png";
declare const __WRITING_LICENSE__:string;
export const downloadsWriting=typeof __WINDOWS_WRITING__!=="undefined"&&__WINDOWS_WRITING__==="editor";

// The native side accepts only these fixed names. A theme never supplies a URL.
export const writingFiles={
  draft:["Draft","Notes"],journal:["Journal","Notes"],
  fineline:["Draft","Fineline"],manuscript:["Draft","Brush","Script"],
} as const;

export function cachedWritingFiles(){
  return typeof __WINDOWS_WRITING__!=="undefined"&&__WINDOWS_WRITING__==="editor"
    ?invoke<string[]>("desktop_writing",{download:false}):Promise.resolve<string[]>([]);
}

async function read(font:string,download:boolean){
  if(__WINDOWS_WRITING__==="editor"){
    return invoke<ArrayBuffer>("desktop_writing",{font,download});
  }else{
    const response=await fetch("/writing/"+font,{cache:"no-store"});
    if(!response.ok)throw Error("Missing cached font");
    return response.arrayBuffer();
  }
}

export async function windowsWriting(hand:Hand,download:boolean):Promise<Handwriting>{
  const [latin,chinese,script]=await Promise.all(writingFiles[hand].map(async font=>
    encodeBase64(new Uint8Array(await read(font,download)))));
  return {hand,latin,chinese,script,license:__WRITING_LICENSE__};
}

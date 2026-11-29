import type {BoardDocument,Id} from "../core/document.ts";
import {encodeBoardMarkdown} from "../platform/board-markdown.ts";
import {renderBoardPng} from "./png-render.ts";

export async function renderBoardMarkdown(doc:BoardDocument,images:ReadonlyMap<Id,Uint8Array>,title:string):Promise<string>{
  const drawings=doc.order.filter(id=>doc.objects[id].kind==="ink"||doc.objects[id].kind==="path");
  if(!drawings.length)return encodeBoardMarkdown(doc,title,{images});
  const canvas=document.createElement("canvas");
  try{
    const {png}=await renderBoardPng(canvas,doc,[],drawings);
    return encodeBoardMarkdown(doc,title,{images,drawingPng:new Uint8Array(await png.arrayBuffer())});
  }finally{canvas.width=canvas.height=1;}
}

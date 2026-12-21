import {isRecord} from "../core/document.ts";
import {readProjectInput} from "../platform/project-archive.ts";
import {renderAppSheet} from "./app-snapshot.ts";
import {renderPng, RenderFailure} from "./png-render.ts";

/** Both headless entry points accept the same isolated sampling request as WebMCP. */
export async function renderCliPng(canvas:HTMLCanvasElement,source:string,options:unknown){
  if(!isRecord(options)||!("frames" in options))return renderPng(canvas,source,options);
  if(Object.keys(options).length!==1||!isRecord(options.frames))
    throw new RenderFailure("INVALID","Use a single --frames JSON object without static PNG options");
  const {document:doc,assets}=await readProjectInput(source);
  const sources=new Map(assets.map(asset=>[asset.meta.id,asset]));
  try{
    const {png,metadata}=await renderAppSheet(doc,id=>sources.get(id),options.frames);
    return {png,metadata:{...metadata,scope:{kind:"frames"}}};
  }catch(error){
    const code=isRecord(error)&&typeof error.code==="string"?error.code:"RENDER_FAILED";
    throw new RenderFailure(code,error instanceof Error?error.message:"Unable to sample animation");
  }
}

import {mathjax} from "@mathjax/src/js/mathjax.js";
import {liteAdaptor} from "@mathjax/src/js/adaptors/liteAdaptor.js";
import type {LiteElement} from "@mathjax/src/js/adaptors/lite/Element.js";
import {RegisterHTMLHandler} from "@mathjax/src/js/handlers/html.js";
import {TeX} from "@mathjax/src/js/input/tex.js";
import "@mathjax/src/js/input/tex/ams/AmsConfiguration.js";
import {SVG} from "@mathjax/src/js/output/svg.js";
import {DefaultFont} from "@mathjax/src/js/output/svg/DefaultFont.js";
import type {DynamicFileList} from "@mathjax/src/js/output/common/FontData.js";
import "@mathjax/mathjax-newcm-font/js/svg/dynamic/calligraphic.js";
import "@mathjax/mathjax-newcm-font/js/svg/dynamic/double-struck.js";
import "@mathjax/mathjax-newcm-font/js/svg/dynamic/fraktur.js";
import "@mathjax/mathjax-newcm-font/js/svg/dynamic/script.js";
import "@mathjax/mathjax-newcm-font/js/svg/dynamic/math.js";

// Install the bundled glyphs synchronously. Other characters (including Chinese)
// use SVG text instead of initiating a network or filesystem font request.
class OfflineFont extends DefaultFont{
  defineDynamicCharacters(files:DynamicFileList){
    for(const file of Object.values(files))file.setup(this);
  }
}
function createTypesetter(){
  const adaptor=liteAdaptor();
  RegisterHTMLHandler(adaptor);
  const output=new SVG({fontCache:"none",fontData:OfflineFont,linebreaks:{inline:false}});
  return (tex:string,display:boolean)=>{
    // A fresh TeX context keeps operator declarations local to one expression.
    const input=new TeX({packages:["base","ams"],maxMacros:500,maxBuffer:8192,
      formatError:(_:unknown,error:Error)=>{throw new Error(error.message);}});
    const doc=mathjax.document("",{InputJax:input,OutputJax:output});
    const container=doc.convert(tex,{display}) as LiteElement;
    const images=adaptor.tags(container,"svg");
    if(images.length!==1)throw Error();
    const svg=images[0];
    const [,top,width,height]=svg.attributes.viewBox.split(" ").map(Number);
    if(![top,width,height].every(Number.isFinite)||width<=0||height<=0||Math.max(width,height,Math.abs(top))>1e6)throw Error();
    const shapes:MathShape[]=[];
    // Keep only geometry. No markup, identifiers, links or styles from the
    // typesetter are inserted into the editor or the read-only HTML document.
    function collect(node:LiteElement,x=0,y=0,sx=1,sy=1){
      const a=node.attributes;
      for(const [,op,values] of (a.transform??"").matchAll(/(\w+)\(([^)]*)\)/g)){
        const [u,v]=values.trim().split(/[ ,]+/).map(Number);
        if(op==="translate"){x+=u*sx;y+=(v??0)*sy;}
        else if(op==="scale"){sx*=u;sy*=v??u;}
        else throw Error();
      }
      if(![x,y,sx,sy].every(Number.isFinite))throw Error();
      if(node.kind==="g"||node.kind==="svg"){
        for(const child of node.children)if("attributes" in child)collect(child,x,y,sx,sy);
      }else if(node.kind==="path"){
        if(a.d)shapes.push({x,y,sx,sy,d:a.d});
      }else if(node.kind==="rect"){
        const d="M"+(a.x??0)+" "+(a.y??0)+"h"+a.width+"v"+a.height+"h-"+a.width+"Z";
        shapes.push({x,y,sx,sy,d,...(a.fill==="none"?{stroke:Number(a["stroke-width"])}:{})});
      }else if(node.kind==="text"){
        shapes.push({x,y,sx,sy,text:adaptor.textContent(node),size:parseFloat(a["font-size"])});
      }else throw Error();
    }
    collect(svg);
    if(!shapes.length)throw Error();
    return {width,height,top,shapes};
  };
}

// Normalized SVG coordinates, 1000 units per em, y=0 at the text baseline.
export type MathShape=Readonly<{x:number;y:number;sx:number;sy:number}&({d:string;stroke?:number}|{text:string;size:number})>;
export type Formula=Readonly<{width:number;height:number;top:number;shapes:readonly MathShape[]}>;
let typeset:ReturnType<typeof createTypesetter>|undefined;
const cache=new Map<string,Formula|null>();
let shapeCount=0;
export function typesetFormula(tex:string,display:boolean):Formula|null{
  if(!tex||tex.length>4096)return null;
  const key=(display?"D":"I")+tex;
  const hit=cache.get(key);
  if(hit!==undefined){cache.delete(key);cache.set(key,hit);return hit;}
  let result:Formula|null=null;
  try{result=(typeset??=createTypesetter())(tex,display);}catch{/* Preserve malformed or unsupported TeX as source. */}
  cache.set(key,result);shapeCount+=result?.shapes.length??0;
  while(cache.size>256||shapeCount>8192){
    const oldest=cache.keys().next().value!;
    shapeCount-=cache.get(oldest)?.shapes.length??0;cache.delete(oldest);
  }
  return result;
}

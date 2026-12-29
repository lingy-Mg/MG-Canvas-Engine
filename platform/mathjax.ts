import {mathjax} from "@mathjax/src/js/mathjax.js";
import {liteAdaptor} from "@mathjax/src/js/adaptors/liteAdaptor.js";
import type {LiteElement} from "@mathjax/src/js/adaptors/lite/Element.js";
import {RegisterHTMLHandler} from "@mathjax/src/js/handlers/html.js";
import {TeX} from "@mathjax/src/js/input/tex.js";
import type {MathShape,Typesetter} from "./formulas.ts";
import {SVG} from "@mathjax/src/js/output/svg.js";
import type {SvgCharOptions,SvgDelimiterData,SvgFontExtensionData} from "@mathjax/src/js/output/svg/FontData.js";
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
const adaptor=liteAdaptor();
RegisterHTMLHandler(adaptor);
export type FormulaFont=SvgFontExtensionData<SvgCharOptions,SvgDelimiterData>;

function svgTransform(node:LiteElement,root:LiteElement,x:number,y:number,sx:number,sy:number,clip:MathShape["clip"]){
  const a=node.attributes;
  let rotation:MathShape["rotation"];
  for(const [,op,values] of (a.transform??"").matchAll(/(\w+)\(([^)]*)\)/g)){
    const [u,v,w]=values.trim().split(/[ ,]+/).map(Number);
    if(op==="translate"){x+=u*sx;y+=(v??0)*sy;}
    else if(op==="scale"){sx*=u;sy*=v??u;}
    else if(op==="rotate"&&node.kind==="path"&&[u,v,w].every(Number.isFinite))rotation=[u,v,w];
    else throw Error();
  }
  // MathJax stretches arrow shafts and long equals signs inside a cropped SVG.
  if(node.kind==="svg"&&node!==root){
    const [left,top,w,h]=a.viewBox.split(" ").map(Number);
    const dx=Number(a.x),dy=Number(a.y);
    if(clip||w!==Number(a.width)||h!==Number(a.height)||w<=0||h<=0)throw Error();
    clip=[x+sx*(dx+(sx<0?w:0)),y+sy*(dy+(sy<0?h:0)),Math.abs(w*sx),Math.abs(h*sy)];
    x+=sx*(dx-left);y+=sy*(dy-top);
  }
  if(![x,y,sx,sy].every(Number.isFinite))throw Error();
  return {x,y,sx,sy,rotation,clip};
}

export function createTypesetter(extensions:readonly string[],fonts:readonly FormulaFont[]=[]):Typesetter{
  const output=new SVG({fontCache:"none",fontData:OfflineFont,linebreaks:{inline:false}});
  for(const font of fonts)output.addExtension(font);
  return (tex,display)=>{
    // A fresh TeX context keeps operator and macro declarations local to one expression.
    const input=new TeX({packages:["base",...extensions],maxMacros:500,maxBuffer:8192,
      formatError:(_:unknown,error:Error)=>{throw new Error(error.message);}});
    const doc=mathjax.document("",{InputJax:input,OutputJax:output});
    const container=doc.convert(tex,{display}) as LiteElement;
    const images=container.children.filter((child):child is LiteElement=>child.kind==="svg");
    if(images.length!==1)throw Error();
    const svg=images[0];
    const [,top,width,height]=svg.attributes.viewBox.split(" ").map(Number);
    if(![top,width,height].every(Number.isFinite)||width<=0||height<=0||Math.max(width,height,Math.abs(top))>1e6)throw Error();
    const shapes:MathShape[]=[];
    // Retain plain geometry and solid colors only. Never copy author-supplied
    // markup, CSS, links or paint-server references into the editor or exports.
    function collect(node:LiteElement,tx=0,ty=0,scaleX=1,scaleY=1,color?:string,crop?:MathShape["clip"]){
      const a=node.attributes;
      const {x,y,sx,sy,rotation,clip}=svgTransform(node,svg,tx,ty,scaleX,scaleY,crop);
      const ink=a.fill==="none"||node.kind==="line"?a.stroke:a.fill;
      if(ink&&ink!=="currentColor"&&ink!=="none"){
        if(!/^(?:#[0-9a-f]{3}|#[0-9a-f]{6}|[a-z]{1,24})$/i.test(ink))throw Error();
        color=ink;
      }
      if(node.kind==="g"||node.kind==="svg"){
        for(const child of node.children)if("attributes" in child)collect(child,x,y,sx,sy,color,clip);
        return;
      }
      const position={x,y,sx,sy,...(color?{color}:{}),...(clip?{clip}:{}),...(rotation?{rotation}:{})};
      if(node.kind==="text"){
        shapes.push({...position,text:adaptor.textContent(node),size:parseFloat(a["font-size"])});
        return;
      }
      let d:string;
      switch(node.kind){
        case "path":d=a.d;break;
        case "rect":d="M"+(a.x??0)+" "+(a.y??0)+"h"+a.width+"v"+a.height+"h-"+a.width+"Z";break;
        case "line":d="M"+a.x1+" "+a.y1+"L"+a.x2+" "+a.y2;break;
        case "polygon":d="M"+a.points+"Z";break;
        case "ellipse":{
          const arc="a"+a.rx+" "+a.ry+" 0 1 0 ";
          d="M"+(Number(a.cx)-Number(a.rx))+" "+a.cy+arc+(2*Number(a.rx))+" 0"+arc+(-2*Number(a.rx))+" 0Z";break;
        }
        default:throw Error();
      }
      const stroke=node.kind==="line"||a.fill==="none"?Number(a["stroke-width"]??70):0;
      if(d)shapes.push({...position,d,...(stroke?{stroke}:{})});
    }
    collect(svg);
    if(!shapes.length)throw Error();
    return {width,height,top,shapes};
  };
}

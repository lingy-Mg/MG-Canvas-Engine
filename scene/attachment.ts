import type {AttachmentObject} from "../core/document.ts";
import type {Box} from "../core/geometry.ts";
import {orientChild} from "../core/similarity.ts";
import {attachmentSizeLabel} from "../features/attachments.ts";
import {FILE_HEADER,filePreview,fileStyle,pagerWidth,projectPreviewButton,type PreviewFormat} from "../features/file-preview.ts";
import {textRows} from "../features/text-layout.ts";
import type {Primitive} from "./board.ts";

export function attachmentDownloadBox(item:AttachmentObject):Box{
  const height=filePreview(item)?FILE_HEADER:item.height;
  const size=Math.min(34,height*.68,item.width*.24),margin=Math.min(10,item.width*.06);
  return orientChild(item,{at:{x:item.at.x+item.width-size-margin,y:item.at.y+(height-size)/2},width:size,height:size,rotation:0});
}

export function attachmentHeader(items:Primitive[],item:AttachmentObject,preview:ReturnType<typeof filePreview>,format:PreviewFormat|undefined,bytes:number){
  const download=attachmentDownloadBox(item),height=preview?FILE_HEADER:item.height;
  const nested=format==="mgcanvas",center=height/2;
  const {color,label}=format?fileStyle(format):{color:"#637287",label:/\.([a-z0-9]{1,8})$/i.exec(item.name)?.[1].toUpperCase()??"FILE"};
  const point=(x:number,y:number)=>({x:item.at.x+x,y:item.at.y+y});
  function rect(x:number,y:number,width:number,h:number,radius:number,fill:string,darkFill=fill,rule=false){
    items.push({kind:"box",box:{at:point(x,y),width,height:h,rotation:0},shape:"rect",radius,fill,darkFill,stroke:"transparent",
      ...(rule?{rule:true as const}:{})});
  }
  function line(x:number,y:number,coords:number[],ink:string,width:number,darkColor=ink){
    const points=[];
    for(let i=0;i<coords.length;i+=2)points.push(point(x+coords[i],y+coords[i+1]));
    items.push({kind:"path",points,color:ink,darkColor,width});
  }
  if(preview){
    items.push({kind:"box",box:preview.box,shape:"rect",radius:9,fill:"#f1f4f8",darkFill:"#181e27",stroke:"transparent"},
      {kind:"text",at:point(item.width/2,FILE_HEADER+preview.box.height/2),text:label,color,darkColor:"#ccd6e5",size:16,weight:600,align:"center"});
  }
  const pager=preview&&!nested?pagerWidth(preview.box):0;
  const right=(nested&&preview?preview.box.at.x+projectPreviewButton(preview.box).x:download.at.x-pager)-item.at.x;
  const icon=height>=40&&right>=106;
  function drawIcon(){
    if(icon&&nested){
      // Two overlapping canvases carry the smile and rays of the app mark.
      const y=center-14;
      rect(18,y-3,29,29,8,"#ffcca3","#aa5627");
      rect(11,y+2,29,29,8,"#ff6800");
      line(11,y,[7,14,9,19,12,21,15,22,18,21,21,18,22,14],"#ffffff",2.6);
      rect(16,y+10,6,6,3,"#241b16");rect(30,y+10,6,6,3,"#241b16");
      line(11,y,[25,0,27,-4],"#ff6800",2.8);line(11,y,[29,3,33,1],"#ff6800",2.8);
    }else if(icon&&!nested){
      const x=13,y=center-17;
      rect(x,y,30,34,7,color);
      rect(x+19,y+3,8,7,2,"#ffffff55");
      if(format==="txt"){
        for(const dy of [14,19,24])rect(x+7,y+dy,dy===24?10:16,2,1,"#ffffff","#ffffff",true);
      }else if(format==="csv"||format==="tsv"){
        for(const dx of [6,13,20])for(const dy of [14,20])rect(x+dx,y+dy,4,4,1,"#ffffff","#ffffff",true);
      }else if(!format){
        line(x,y,[19,17,12,24,9,24,7,22,7,19,16,10,20,10,23,13,23,17,13,27],"#ffffff",1.8);
      }else{
        const glyph={pdf:"PDF",docx:"W",xlsx:"X",pptx:"P",ai:"Ai",psd:"Ps"}[format];
        items.push({kind:"text",at:point(x+15,y+20),text:glyph,size:format==="pdf"?11:17,color:"#ffffff",weight:700,align:"center"});
      }
    }
  }
  drawIcon();
  const left=icon?56:Math.min(10,item.width*.06),space=Math.max(1,right-left-8);
  const title=format?item.name.slice(0,-format.length-1)||item.name:item.name;
  const size=Math.min(14,height*.29),spacing=Math.min(9,height*.17);
  items.push({kind:"text",at:point(left,center-spacing),text:textRows(title,space,size,{maxLines:1})[0]??"",
    color:"#202937",darkColor:"#f5f7fb",size,weight:650,align:"left",maxWidth:space});
  const meta=point(left,center+spacing);
  items.push({kind:"text",at:meta,text:label,color,darkColor:nested?"#ffb275":"#c0d4ec",
    size:Math.min(11,height*.23),weight:700,align:"left",maxWidth:space});
  const offset=Math.max(26,label.length*8+5);
  const sizeSpace=space-offset-(preview&&!nested&&!pager?Math.min(78,item.width-196):0);
  if(sizeSpace>=44)items.push({kind:"text",at:{x:meta.x+offset,y:meta.y},text:item.reference?"↗ 引用":"·  "+attachmentSizeLabel(bytes),
    color:"#647184",darkColor:"#b4bfd0",size:Math.min(11,height*.23),weight:500,align:"left",maxWidth:sizeSpace});
  items.push({kind:"box",box:download,shape:"rect",radius:9,fill:nested?"#ffeddc":"#eff3f8",darkFill:nested?"#543728":"#343f50",stroke:"transparent"});
  const scale=download.width/34;
  for(const path of [[17,9,17,21],[12,16,17,21,22,16],[9,21,9,25,25,25,25,21]])
    line(download.at.x-item.at.x,download.at.y-item.at.y,path.map(v=>v*scale),nested?"#ac430c":"#415269",1.8*scale,nested?"#ffc498":"#dce5f2");
}

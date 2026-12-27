import type {Box} from "../core/geometry.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import type {Primitive} from "./board.ts";
import type {SummaryLayout} from "./mindmap-summary.ts";

const light={text:"#34304f",fill:"#f6f5ff",wire:"#635e8f"};
const dark={text:"#f0edff",fill:"#302d44",wire:"#bcb5ef"};
export const summaryColors=(theme:WorkspaceTheme)=>theme==="dark"?dark:light;
let language:"zh-CN"|"en"="zh-CN";
export const summaryLanguage=()=>language;
export function setSummaryLanguage(next:typeof language){language=next;}

/** All consumers, including exported artwork, share the same local paths and measured rows. */
export function summaryPrimitives(layout:SummaryLayout,scale:number):Primitive[]{
  const {summary,paths,dots,proxies,box,lines}=layout,summaryId=summary.id;
  const items:Primitive[]=[];
  for(const segments of paths){
    if(!segments.length)continue;
    const points=[segments[0].from,...segments.map(s=>s.to)];
    items.push({kind:"path",summaryId,segments,points,curved:true,width:1.8*scale,color:light.wire,darkColor:dark.wire});
  }
  const radius=2.8*scale;
  for(const {x,y} of dots){
    items.push({kind:"box",summaryId,shape:"rect",radius,decoration:true,
      box:{at:{x:x-radius,y:y-radius},width:2*radius,height:2*radius,rotation:0},
      fill:light.wire,darkFill:dark.wire,stroke:"transparent",strokeWidth:0});
  }
  function caption(frame:Box,rows:readonly string[],proxy:boolean){
    items.push({kind:"box",summaryId,box:frame,shape:"rect",radius:8*scale,
      fill:light.fill,darkFill:dark.fill,stroke:light.wire,darkStroke:dark.wire,strokeWidth:(proxy?1:1.8)*scale});
    items.push({kind:"nodeLabel",summaryId,box:frame,rows,text:rows.join("\n"),maxLines:rows.length,
      fontSize:(proxy?12:16)*scale,weight:proxy?500:600,color:light.text,darkColor:dark.text});
  }
  for(const {box:frame,count} of proxies)
    caption(frame,[language==="en"?count+" folded":"折叠 "+count+" 项"],true);
  const missing=2-summary.topicIds.length;
  caption(box,missing>0?[...lines,language==="en"?"Add "+missing+" more":"待补 "+missing+" 项"]:lines,false);
  return items;
}

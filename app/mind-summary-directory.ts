import type {Id,MindMap,MindSummary} from "../core/document.ts";
import {boxBounds} from "../core/geometry.ts";
import {layoutIndex,layoutMap,topicWorldBox} from "../features/mindmap-layout.ts";
import {mergeBounds} from "../scene/board.ts";
import {layoutMindSummaries,type SummaryLayout} from "../scene/mindmap-summary.ts";
import {layerQuery} from "./layer-search.ts";
import {TopicOutline} from "./topic-outline.ts";

export type SummaryFilter="all"|"related"|"missing"|"hidden";
export type DirectoryRow=Readonly<{
  summary:MindSummary;name:string;related:boolean;missing:number;hidden:boolean;folded:number;
}>;

/** Built on opening the directory, never on canvas movement. Topic names are indexed once
 * even when a topic belongs to a large number of summaries. */
export class SummaryDirectory{
  readonly rows:DirectoryRow[];
  private outline:TopicOutline;
  constructor(map:MindMap,topicId?:Id){
    this.outline=new TopicOutline(map);
    const layouts=new Map(layoutMindSummaries(map).map(layout=>[layout.summary.id,layout]));
    this.rows=(map.summaries??[]).map(summary=>{
      const layout=layouts.get(summary.id);
      return {summary,name:layerQuery(summary.text),related:!!topicId&&summary.topicIds.includes(topicId),
        missing:Math.max(0,2-summary.topicIds.length),hidden:!layout,
        folded:layout?.proxies.reduce((n,p)=>n+p.count,0)??0};
    });
  }
  filter(kind:SummaryFilter,text:string){
    const query=layerQuery(text);
    return this.rows.filter(row=>{
      if(kind!=="all"&&!row[kind])return false;
      return !query||row.name.includes(query)||row.summary.topicIds.some(id=>this.outline.byId.get(id)?.name.includes(query));
    });
  }
  // Show the matching source first even if it lies beyond the short preview.
  sources(row:DirectoryRow,text:string){
    const query=layerQuery(text),ids=row.summary.topicIds;
    const match=query&&ids.find(id=>this.outline.byId.get(id)?.name.includes(query));
    const first=match?[match,...ids.slice(0,3).filter(id=>id!==match)].slice(0,3):ids.slice(0,3);
    const labels=first.map(id=>{
      const source=this.outline.byId.get(id)!,context=this.outline.context(source,false);
      return context?context+" › "+source.caption:source.caption;
    });
    return labels.join(" · ")+(ids.length>first.length?"  +"+(ids.length-first.length):"");
  }
}

/** The layout bounds stop at the leaders. Include the complete source boxes and
 * the visible ancestors of folded sources without unfolding or selecting them. */
export function summaryViewBounds(map:MindMap,layout:SummaryLayout){
  const visible=layoutIndex(layoutMap(map));
  let bounds=layout.bounds;
  function add(id:Id){
    const row=visible.get(id);
    if(row)bounds=mergeBounds(bounds,boxBounds(row.box));
  }
  layout.summary.topicIds.forEach(add);
  for(const proxy of layout.proxies)add(proxy.topicId);
  const {min,max}=bounds;
  return boxBounds(topicWorldBox(map,{at:min,width:max.x-min.x,height:max.y-min.y,rotation:0}));
}

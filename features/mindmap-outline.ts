import type {TopicOutlineRow} from "./mindmap.ts";
import {MAX_TOPIC_LENGTH} from "./plain-text.ts";
import {normalizeBreaks} from "./text-layout.ts";

const MAX_OUTLINE_TOPICS=10_000;

/** An ordered outline with separate heading and list depths. */
export class MindMapOutline {
  readonly rows:TopicOutlineRow[]=[];
  private headings:{level:number;index:number}[]=[];
  private list:{level:number;index:number}[]=[];

  get section(){return this.headings.at(-1)?.index;}

  add(text:string,parent?:number,verbatim=false):number|undefined{
    const normalized=normalizeBreaks(text),label=verbatim?normalized:normalized.trim();
    if(!verbatim&&!label)return;
    if(label.length>MAX_TOPIC_LENGTH)throw new Error(`「${label.slice(0,24)}…」超过每个主题 ${MAX_TOPIC_LENGTH} 个字符的上限。`);
    if(this.rows.length>=MAX_OUTLINE_TOPICS)throw new Error(`一次最多可导入 ${MAX_OUTLINE_TOPICS} 个脑图主题。`);
    return this.rows.push({text:label,parent})-1;
  }

  heading(level:number,text:string){
    this.list.length=0;
    while((this.headings.at(-1)?.level??-1)>=level)this.headings.pop();
    const index=this.add(text,this.section);
    if(index!==undefined)this.headings.push({level,index});
  }

  paragraph(text:string){
    this.list.length=0;
    this.add(text,this.section);
  }

  listItem(level:number,text:string){
    while((this.list.at(-1)?.level??-1)>=level)this.list.pop();
    const index=this.add(text,this.list.at(-1)?.index??this.section);
    if(index!==undefined)this.list.push({level,index});
  }
}

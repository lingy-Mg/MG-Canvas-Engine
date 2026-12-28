import type {BoardDocument,BoardObject,Connector,Endpoint,Id,MindMap,ShapeObject,TopicImage} from "../core/document.ts";
import {isImageAsset,objectAssetId} from "../core/document.ts";
import {flowGroupOf} from "../core/flow-groups.ts";
import {walkTopics} from "../core/topic-tree.ts";
import {appointments} from "../features/calendar-notes.ts";
import {ganttPlan} from "../features/gantt.ts";
import {localToday} from "../features/gantt-chart.ts";
import {completedTopicIds} from "../features/mindmap-completion.ts";
import {escapeMarkdownLine,summaryMarkdownRows} from "../features/mindmap-markdown.ts";
import {normalizeBreaks} from "../features/text-layout.ts";
import {calendarHoliday} from "../features/calendar-holidays.ts";
import {bindMedia} from "../features/markdown-media.ts";
import {cardBlocks} from "../features/card-content.ts";
import {formatTodos,isTodo,parseTodos} from "../features/todo.ts";
import {controlField,controlSource,readField} from "../features/interaction-values.ts";
import {encodeBase64} from "./project.ts";
import {DEFAULT_SECTION_TITLE} from "../core/section.ts";

type PositionedObject=Exclude<BoardObject,Connector>;
const position=(item:PositionedObject)=>item.kind==="mindmap"?item.origin:item.at;
const singleLine=(text:string)=>text.replace(/\s+/g," ").trim();
const inline=(text:string)=>normalizeBreaks(text).trim().split("\n").map(line=>escapeMarkdownLine(line.trim())).join("<br>");
const firstLine=(text:string)=>normalizeBreaks(text).trim().split("\n",1)[0].trim();
const maxListIndent=24;

function itemLabels(entries:readonly (readonly [Id,string])[],kind:string):Map<Id,string>{
  const counts=new Map<string,number>();
  for(const [,label] of entries)counts.set(label,(counts.get(label)??0)+1);
  return new Map(entries.map(([id,label],i)=>[id,!label?`未命名${kind} ${i+1}`:
    counts.get(label)===1?label:`${label}（${kind} ${i+1}）`]));
}

function mindMapSection(map:MindMap,title:string,picture:(image:TopicImage)=>string){
  const rows=[...walkTopics(map)],completed=completedTopicIds(map);
  const labels=itemLabels(rows.slice(1).map(({topic})=>[topic.id,topic.text.trim()]),"主题");
  labels.set(map.rootId,title);
  const lines:string[]=[];
  for(const {topic,parentId,depth} of rows){
    const details:string[]=[];
    if(topic.image)details.push(picture(topic.image));
    // Very deep trees can exhaust a Markdown parser's stack or repeat huge amounts of indentation.
    if(parentId!==null&&depth>maxListIndent+1)details.push("上级主题："+inline(labels.get(parentId)!));
    if(topic.date)details.push(topic.endDate?topic.date+" 至 "+topic.endDate:topic.date);
    if(topic.task?.owner)details.push("负责人 "+inline(topic.task.owner));
    if(topic.task?.progress&&!topic.childIds.length)details.push(topic.task.progress+"%");
    if(topic.task?.predecessors)details.push("前置 "+topic.task.predecessors.map(id=>inline(labels.get(id)!)).join("、"));
    const label=inline(labels.get(topic.id)!)+(details.length?" · "+details.join(" · "):"");
    if(depth===0)lines.push("### "+label+(completed.has(topic.id)?" · 已完成":""),"");
    else lines.push("  ".repeat(Math.min(depth-1,maxListIndent))+"- "+(completed.has(topic.id)?"[x] ":"")+label);
  }
  for(const part of summaryMarkdownRows(map,map.rootId,Infinity,false,labels))lines.push(part.trimEnd());
  return {labels,markdown:lines.join("\n").trimEnd()};
}

const arrows={none:"—",start:"←",end:"→",both:"↔"} as const;
const shapeNames={rect:"矩形",triangle:"三角形",diamond:"菱形"} as const;
function flowSection(doc:BoardDocument,shapes:readonly Extract<BoardObject,ShapeObject>[],links:readonly Connector[],mindLabels:ReadonlyMap<Id,ReadonlyMap<Id,string>>){
  const bound=new Set<Id>();
  for(const link of links)for(const endpoint of [link.from,link.to])if(endpoint.kind==="anchor")bound.add(endpoint.objectId);
  const nodes=shapes.filter(({id,content,interaction})=>(!content&&!isTodo(interaction))||bound.has(id)||flowGroupOf(doc,id));
  const labels=itemLabels(nodes.map(({id,content,label})=>[id,content?
    (content.kind==="todo"?"待办清单":content.kind==="calculator"?"计算卡片":content.kind==="sticky"?"便签":"Markdown 文档")+(label.trim()?`「${firstLine(label)}」`:""):label.trim()]),"节点");
  function endpointLabel(endpoint:Endpoint){
    if(endpoint.kind==="free")return `自由端点（${endpoint.point.x}, ${endpoint.point.y}）`;
    if(endpoint.topicId===undefined){
      const item=doc.objects[endpoint.objectId],label=labels.get(item.id);
      if(label)return inline(label);
      switch(item.kind){
        case "text":return "文字「"+inline(firstLine(item.text))+"」";
        case "attachment":return "附件「"+inline(item.name)+"」";
        case "section":return "区域框「"+inline(item.title||DEFAULT_SECTION_TITLE)+"」";
        case "connector":return "连线「"+inline(item.label||item.id)+"」";
        case "image":return "图片「"+inline(item.id)+"」";
        case "timer":return item.title?inline(item.title):item.mode==="countdown"?"倒计时 "+item.seconds+" 秒":"正计时";
        case "calendar":return "日历「"+item.month+"」";
        case "gantt":return "甘特图「"+inline(item.title)+"」";
        case "table":return "表格「"+inline(item.id)+"」";
        case "path":return "路径「"+inline(item.id)+"」";
        case "ink":return "笔迹「"+inline(item.id)+"」";
        default:return inline(item.id);
      }
    }
    const map=doc.objects[endpoint.objectId] as MindMap;
    const names=mindLabels.get(map.id)!;
    const root="脑图「"+inline(names.get(map.rootId)!)+"」";
    return endpoint.topicId===map.rootId?root:root+" / "+inline(names.get(endpoint.topicId)!);
  }
  const groups=new Map<Id|undefined,{nodes:string[];links:string[]}>();
  function groupFor(id:Id){
    const key=flowGroupOf(doc,id);
    let group=groups.get(key);
    if(!group){group={nodes:[],links:[]};groups.set(key,group);}
    return group;
  }
  for(const node of nodes){
    const shape=!node.content&&(node.shape!=="rect"||!node.label.trim())?`（${shapeNames[node.shape]}）`:"";
    groupFor(node.id).nodes.push("- "+inline(labels.get(node.id)!)+shape);
  }
  for(const {id,from,to,arrow,label} of links){
    const connection=`- ${endpointLabel(from)} ${arrows[arrow]} ${endpointLabel(to)}`;
    groupFor(id).links.push(connection+(label.trim()?`（${inline(label)}）`:""));
  }
  const parts:string[]=[];
  let groupNumber=0;
  for(const [id,group] of groups){
    if(id)parts.push(`### 流程组 ${++groupNumber}`);
    else if(groups.size>1)parts.push("### 未分组");
    if(group.nodes.length)parts.push("**节点**\n\n"+group.nodes.join("\n"));
    if(group.links.length)parts.push("**连线**\n\n"+group.links.join("\n"));
  }
  return parts;
}

function quoteMarkdown(source:string){
  return normalizeBreaks(source).split("\n").map(line=>line?"> "+line:">").join("\n");
}

function plainMarkdown(source:string){
  const lines=normalizeBreaks(source).trim().split("\n").map(line=>escapeMarkdownLine(line.trim()));
  return lines.map((line,i)=>line&&lines[i+1]?line+"  ":line).join("\n");
}

type MarkdownMedia=Readonly<{images:ReadonlyMap<Id,Uint8Array>;drawingPng?:Uint8Array}>;

/** Read the whole document, including folded topics and locally hidden layers. */
export function encodeBoardMarkdown(doc:BoardDocument,title:string,media?:MarkdownMedia):string{
  const definitions:string[]=[],imageRefs=new Map<Id,string>();
  const reference=(name:string,mime:string,bytes:Uint8Array)=>{
    const key=`mgcanvas-${doc.id}-${name}`;
    definitions.push(`[${key}]: data:${mime};base64,${encodeBase64(bytes)}`);
    return key;
  };
  const imageReference=(assetId:Id,name:string)=>{
    let key=imageRefs.get(assetId);
    if(!key){
      const bytes=media?.images.get(assetId);
      if(!bytes)throw new Error("画板中的图片原始数据缺失。");
      key=reference(name,doc.assets[assetId].mime,bytes);
      imageRefs.set(assetId,key);
    }
    return key;
  };
  function topicPicture({assetId,pixelWidth,pixelHeight}:TopicImage){
    const label=`主题图片（${pixelWidth} × ${pixelHeight}）`;
    return media?`![${label}][${imageReference(assetId,"topic-"+(imageRefs.size+1))}]`:label;
  }
  function documentSource(item:ShapeObject){
    if(!media||!item.content?.media)return item.label;
    let result="",last=0;
    for(const r of bindMedia(item.label,cardBlocks(item.label),item.content.media)){
      const {assetId,name}=r.media,asset=doc.assets[assetId];
      result+=item.label.slice(last,r.from);last=r.to;
      if(r.embed&&isImageAsset(asset)){
        const key=imageReference(assetId,"document-"+(imageRefs.size+1));
        result+="!["+inline(name)+"]["+key+"]";
      }else result+="（附件："+inline(name)+"）";
    }
    return result+item.label.slice(last);
  }
  const objects=doc.order.map(id=>doc.objects[id]);
  const positioned=objects.filter(item=>item.kind!=="connector").sort((a,b)=>{
    const p=position(a),q=position(b);
    return p.y-q.y||p.x-q.x;
  });
  const parts=["# "+(inline(singleLine(title))||"未命名画板")];
  function section(heading:string,entries:readonly string[]){
    if(!entries.length)return;
    parts.push("## "+heading);
    for(const entry of entries)parts.push(entry);
  }
  section("区域框",positioned.filter(item=>item.kind==="section").map(({title,description})=>
    "### "+(inline(title)||DEFAULT_SECTION_TITLE)+(description.trim()?"\n\n"+plainMarkdown(description):"")));

  const maps=positioned.filter(item=>item.kind==="mindmap");
  const mapTitles=itemLabels(maps.map(map=>[map.id,map.topics[map.rootId].text.trim()]),"脑图");
  const mindLabels=new Map<Id,ReadonlyMap<Id,string>>();
  section("思维导图",maps.map(map=>{
    const {labels,markdown}=mindMapSection(map,mapTitles.get(map.id)!,topicPicture);
    mindLabels.set(map.id,labels);
    return markdown;
  }));

  const shapes=positioned.filter(item=>item.kind==="shape");
  section("待办清单",shapes.flatMap(({interaction:c,id,label,content})=>{
    const card=content?.kind==="todo";
    if(!card&&(!c||!isTodo(c)))return [];
    const value=card?label:readField(key=>doc.objects[key],controlSource(id,c!),controlField(c!));
    const rows=parseTodos(value??"").map(row=>({...row,text:inline(row.text)}));
    return ["### "+(inline(card?content.title??"":label)||"待办清单")+"\n\n"+(formatTodos(rows)||"（空白）")];
  }));
  section("流程与连线",flowSection(doc,shapes,objects.filter(item=>item.kind==="connector"),mindLabels));
  section("文字、便签与文档",positioned.flatMap(item=>{
    if(item.kind==="text")return ["### 文字\n\n"+(plainMarkdown(item.text)||"（空白）")];
    if(item.kind!=="shape"||!item.content||item.content.kind==="todo")return [];
    if(item.content.ranking){
      const {tiers,pool}=item.content.ranking,images=new Map(item.content.media?.map(m=>[m.path,m]));
      const rows=[...tiers,{name:"待排",items:pool}].map(({name,items})=>{
        const values=items.map(entry=>{
          const image=entry.image&&images.get(entry.image);
          if(!image)return inline(entry.text);
          const label=inline(entry.text||image.name);
          return media?"!["+label+"]["+imageReference(image.assetId,"tier-"+(imageRefs.size+1))+"]":label;
        });
        return "- "+inline(name)+"　"+(values.join("、")||"—");
      });
      return ["### "+inline(item.label||"分档榜单")+"\n\n"+rows.join("\n")];
    }
    if(item.content.kind==="calculator")return ["### "+inline(item.content.title||"计算卡片")+"\n\n"+(plainMarkdown(item.label)||"（空白）")];
    if(item.content.kind==="sticky")return ["### 便签\n\n"+(plainMarkdown(item.label)||"（空白）")];
    return ["### Markdown 文档\n\n"+(item.label.trim()?quoteMarkdown(documentSource(item)):"（空白）")];
  }));
  section("计时器",positioned.filter(item=>item.kind==="timer").map(item=>
    (item.title?inline(item.title)+" · ":"")+(item.mode==="countdown"?"倒计时 "+item.seconds+" 秒":"正计时")));
  section("日历",positioned.filter(item=>item.kind==="calendar").map(item=>{
    const days=new Set(Object.keys(item.entries));
    for(const t of item.taskLinks??[])if(t.date)days.add(t.date);
    for(const [day,name] of Object.entries(item.holidays??{}))if(name)days.add(day);
    return ["### "+item.month,...[...days].sort().map(day=>{
      const holiday=calendarHoliday(day,item),notes=[...appointments(item,day)
        .map(t=>(t.progress===100?"✓ ":t.progress+"% ")+t.text),item.entries[day]].filter(Boolean).join("\n");
      return "- "+day+(holiday?" 【"+inline(holiday)+"】":"")+(notes?"  "+notes.split("\n").map(inline).join("、"):"");
    })].join("\n");
  }));
  section("甘特图",positioned.filter(item=>item.kind==="gantt").map(chart=>{
    const plan=ganttPlan(chart,localToday());
    return ["### "+inline(chart.title),"","| 任务 | 负责人 | 开始 | 结束 | 进度 | 前置任务 |","| --- | --- | --- | --- | --- | --- |",
      ...plan.rows.map(row=>{
        const {topic,start,finish,progress,depth}=row;
        const previous=topic.task?.predecessors?.map(id=>inline(plan.topics[id].text)).join("、")??"";
        return "| "+"　".repeat(Math.min(depth,12))+inline(topic.text)+" | "+inline(topic.task?.owner??"")+" | "+
          (start??"")+" | "+(row.summary?finish:topic.endDate??(start?"里程碑":""))+" | "+progress+"% | "+previous+" |";
      })].join("\n");
  }));
  section("表格",positioned.filter(item=>item.kind==="table").map(({cells})=>{
    const [header,...body]=cells.map(row=>"| "+row.map(cell=>inline(cell.text)).join(" | ")+" |");
    return [header,"| "+cells[0].map(()=>"---").join(" | ")+" |",...body].join("\n");
  }));

  const pictures=positioned.flatMap(item=>{
    const assetId=objectAssetId(item),asset=assetId?doc.assets[assetId]:undefined;
    return isImageAsset(asset)?[{item,asset}]:[];
  });
  section("图片",pictures.map(({item,asset:{id:assetId,pixelWidth,pixelHeight}},i)=>{
    const name=item.kind==="shape"?"节点图片"+(item.label.trim()?" · "+inline(singleLine(item.label)):""):`图片 ${i+1}`;
    const label=`${name}（${pixelWidth} × ${pixelHeight}）`;
    if(!media)return "- "+label;
    const key=imageReference(assetId,`image-${i+1}`);
    return `![${label}][${key}]`;
  }));
  section("附件",positioned.filter(item=>item.kind==="attachment").map(item=>"- "+inline(item.name)));
  const inkCount=positioned.filter(item=>item.kind==="ink").length,pathCount=positioned.filter(item=>item.kind==="path").length;
  if(inkCount||pathCount){
    const drawings=[[
      inkCount?`- 手写笔迹 ${inkCount} 条`:"",
      pathCount?`- 矢量路径 ${pathCount} 条`:"",
    ].filter(Boolean).join("\n")];
    if(media?.drawingPng)drawings.push(`![手绘与路径预览][${reference("drawings","image/png",media.drawingPng)}]`);
    section("手绘与路径",drawings);
  }
  if(definitions.length)parts.push(definitions.join("\n"));
  if(!objects.length)parts.push("（空白画板）");
  return parts.join("\n\n")+"\n";
}

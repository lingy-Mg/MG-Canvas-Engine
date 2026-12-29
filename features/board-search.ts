import {isCard,type BoardDocument,type BoardObject,type CardObject,type Id,type MindMap} from "../core/document.ts";
import type {CardKind} from "../core/card.ts";
import type {TaskMember} from "../core/task-links.ts";
import type {CalendarObject} from "../core/calendar.ts";
import {walkTopics} from "../core/topic-tree.ts";
import {calendarNote} from "./calendar-notes.ts";
import {cardBlocks,type Inline} from "./card-content.ts";
import {graphemePrefix,normalizeBreaks} from "./text-layout.ts";
import {parseTodos} from "./todo.ts";

export type SearchKind=CardKind|"text"|"shape"|"connector"|"topic"|"summary"|"note"|"cell"|"gantt"|"calendar"|"section"|"attachment"|"timer";
export type SearchField="text"|"title"|"owner"|"date"|"endDate"|"description"|"holiday"|"tier"|"item";
export type SearchSpan=Readonly<{start:number;end:number}>;
export type SearchOptions=Readonly<{
  /** Apply exact matching separately to every whitespace-delimited term. */
  exact?:boolean;
  /** Default skips 1–3 digit terms in task dates only. True includes all, false excludes all. */
  includeDates?:boolean;
}>;

/** Offsets are UTF-16, end exclusive. Spans address the displayed excerpt.
 * sourceStart/End address the first match in the original field (LF card source).
 * Rows and columns are zero-based; paragraph and sibling ordinal are for display.
 * The owner ID is always required, as child IDs are only unique inside one object. */
export type SearchHit=Readonly<{
  id:Id;kind:SearchKind;field:SearchField;text:string;path:string;spans:readonly SearchSpan[];
  count:number;sourceStart:number;sourceEnd:number;sourceSpans?:readonly SearchSpan[];
  topicId?:Id;summaryId?:Id;foldedBy?:Id;ordinal?:string;
  taskId?:Id;group?:Id;day?:string;key?:Id;
  row?:number;col?:number;rowKey?:number;colKey?:number;paragraph?:number;
}>;

type Location=Omit<SearchHit,"field"|"text"|"path"|"spans"|"count"|"sourceStart"|"sourceEnd"|"sourceSpans">;
type Value={raw:string;normalized:string;offset:number;runs?:readonly Inline[]};
type Trail={name:Value;parent?:Trail;root:Value};
type Place=Location & {field:SearchField;value:Value;trail?:Trail;task?:Pick<TaskMember,"owner"|"date"|"endDate">};
type Places=Generator<Place|undefined>;
const normalize=(text:string)=>text.normalize("NFC").toLowerCase();
const value=(raw:string,offset=0,runs?:readonly Inline[]):Value=>({raw,normalized:normalize(raw),offset,runs});
const branch=(name:Value,parent?:Trail):Trail=>({name,parent,root:parent?.root??name});
const segmenter=new Intl.Segmenter("zh",{granularity:"grapheme"});

const digit=/\p{Nd}/u,word=/[\p{Script=Latin}\p{M}\p{Nd}_]/u;
/** Return the entire neighbor even when a UTF-16 offset points at the low surrogate. */
function adjacent(text:string,offset:number){
  const code=text.charCodeAt(offset);
  if(code>=0xd800&&code<=0xdfff)return code<0xdc00?text.slice(offset,offset+2):text.slice(offset-1,offset+1);
  return text[offset]??"";
}
function searchTerm(text:string,exact:boolean){
  const shortNumber=/^\p{Nd}{1,3}$/u.test(text);
  // Han terms match a whole (trimmed) field, including a single breadcrumb component.
  // Digits may touch units or surrounding prose. Latin words cannot split an identifier.
  const wholeField=exact&&/\p{Script=Han}/u.test(text);
  const boundary=exact&&!wholeField?(/^\p{Nd}+(?:-\p{Nd}+)*$/u.test(text)?digit:word):undefined;
  const left=boundary?.test(adjacent(text,0)),right=boundary?.test(adjacent(text,text.length-1));
  function index(source:string,from=0){
    if(wholeField)return from===0&&source.trim()===text?source.indexOf(text):-1;
    let at=source.indexOf(text,from);
    if(boundary)while(at>=0){
      if(!(left&&boundary.test(adjacent(source,at-1)))&&!(right&&boundary.test(adjacent(source,at+text.length))))break;
      at=source.indexOf(text,at+1);
    }
    return at;
  }
  return {text,shortNumber,index};
}
type Term=ReturnType<typeof searchTerm>;

/** Cache belongs to one open find panel. Never retain an unfinished iterator or a query.
 * Table names can change independently of the immutable table object. */
export class SearchCache {
  private byObject=new WeakMap<BoardObject,{name:string;places:Place[]}>();
  clear(){this.byObject=new WeakMap();}
  *read(item:BoardObject,name:string):Places{
    const saved=this.byObject.get(item);
    if(saved?.name===name){yield* saved.places;return;}
    const places:Place[]=[];
    for(const place of positions(item,name)){
      if(place)places.push(place);
      yield place;
    }
    this.byObject.set(item,{name,places});
  }
}

/** A yielded undefined is a checkpoint even if nothing matched. Call return() or drop the
 * iterator on cancellation. A single table, document or tree can span many slices. */
export function* searchBoard(doc:BoardDocument,query:string,include:(id:Id)=>boolean=()=>true,cache?:SearchCache,options:SearchOptions={}):Generator<SearchHit|undefined>{
  const terms=[...new Set(normalize(query).trim().split(/\s+/u).filter(Boolean))].map(t=>searchTerm(t,!!options.exact));
  if(!terms.length)return;
  const dateTerms=terms.filter(t=>options.includeDates??!t.shortNumber);
  const ancestors=new WeakMap<Trail,Set<Term>>();
  let budget=64;
  for(const id of doc.order){
    if(--budget<=0){budget=64;yield;}
    if(!include(id))continue;
    const item=doc.objects[id],names=doc.scriptObjects?.names;
    const name=item.kind==="table"&&names&&Object.hasOwn(names,id)?names[id]:"";
    for(const place of cache?cache.read(item,name):positions(item,name)){
      if(!place){yield;continue;}
      const {field,value:main,trail,task,...location}=place;
      budget-=1+(main.raw.length>>9);
      if(budget<=0){budget=64;yield;}
      const auxiliary=task&&taskMatch(task,terms,dateTerms);
      if(!auxiliary&&!terms.some(t=>t.index(main.normalized)>=0))continue;
      // A cell's derived name and address can qualify a match, but a bare "1"
      // should not make every B1, B10, B11… count as user-entered content.
      if(terms.length>1&&!terms.every(t=>t.index(main.normalized)>=0||auxiliary?.matched.has(t)||
        (!(location.kind==="cell"&&t.shortNumber)&&inPath(trail,t))))continue;
      const shown=auxiliary?.value??main;
      const excerpt=yield* describe(shown,auxiliary?.terms??terms);
      const path=pathText(auxiliary&&main.raw?branch(main,trail):trail);
      yield {...location,field:auxiliary?.field??field,path,...excerpt};
    }
  }

  // Each title is considered once per query, including on an arbitrarily deep chain.
  function inPath(node:Trail|undefined,term:Term){
    if(!node)return false;
    const pending:Trail[]=[];
    let ancestor:Trail|undefined=node;
    while(ancestor&&!ancestors.has(ancestor)){pending.push(ancestor);ancestor=ancestor.parent;}
    let inherited=ancestor?ancestors.get(ancestor)!:new Set<Term>();
    while(pending.length){
      const next=pending.pop()!;
      const extra=terms.filter(t=>!inherited.has(t)&&t.index(next.name.normalized)>=0);
      if(extra.length)inherited=new Set([...inherited,...extra]);
      ancestors.set(next,inherited);
    }
    return inherited.has(term);
  }
}

function taskMatch(task:NonNullable<Place["task"]>,terms:Term[],dateTerms:Term[]){
  let field:SearchField|undefined,first:Value|undefined;
  const matched=new Set<Term>();
  for(const key of ["owner","date","endDate"] as const){
    const eligible=key==="owner"?terms:dateTerms,text=task[key];
    if(!eligible.length||!text)continue;
    const part=value(text);
    for(const t of eligible)if(t.index(part.normalized)>=0){
      matched.add(t);first??=part;field??=key;
    }
  }
  return first&&field?{value:first,field,matched,terms:field==="owner"?terms:dateTerms}:undefined;
}

function pathText(node?:Trail){
  const caption=(part:Value)=>graphemePrefix(part.raw.trim(),64);
  const names:string[]=[];
  for(;node&&names.length<3;node=node.parent)names.unshift(caption(node.name));
  if(node)names.unshift(caption(node.root),...(node.parent?["…"]:[]));
  return names.filter(Boolean).join(" › ");
}

/** Keep the complete count but bound the number of decorations in a long paragraph. */
function* describe(part:Value,terms:Term[]){
  const {raw,normalized}=part;
  const ranges:SearchSpan[]=[];
  let count=0;
  for(const term of terms){
    let n=0;
    for(let i=term.index(normalized);i>=0;i=term.index(normalized,i+term.text.length)){
      if(n<16)ranges.push({start:i,end:i+term.text.length});
      if(++n%1024===0)yield;
    }
    count=Math.max(count,n);
  }
  ranges.sort((a,b)=>a.start-b.start||b.end-a.end);
  const matches:SearchSpan[]=[];
  for(const span of ranges){
    const prev=matches.at(-1);
    if(prev&&span.start<prev.end){
      if(span.end>prev.end)matches[matches.length-1]={start:prev.start,end:span.end};
    }else if(matches.length<16)matches.push(span);
    else break;
  }
  const simple=/^[\x20-\x7e\u3400-\u9fff\uff01-\uff60\u3001\u3002]*$/u.test(raw);
  const parts=simple?undefined:segmenter.segment(raw);
  const floor=(i:number)=>parts?.containing(i)?.index??i;
  const ceil=(i:number)=>{
    const last=parts?.containing(i-1);
    return last?last.index+last.segment.length:i;
  };
  if(parts&&(raw.length!==normalized.length||raw!==raw.normalize("NFC"))){
    // NFC may compose multiple characters; lowercasing can also expand a character.
    let index=0,from=0,steps=0,start=0;
    for(const g of parts){
      const to=from+normalize(g.segment).length;
      while(index<matches.length&&matches[index].start<to){
        const m=matches[index];
        if(m.start>=from)start=g.index;
        if(m.end>to)break;
        matches[index++]={start,end:g.index+g.segment.length};
      }
      if(index===matches.length)break;
      if(++steps%1024===0)yield;
      from=to;
    }
  }else if(parts){
    for(const [i,m] of matches.entries())matches[i]={start:floor(m.start),end:ceil(m.end)};
  }
  for(let i=matches.length-1;i>0;i--)if(matches[i].start<matches[i-1].end){
    matches[i-1]={start:matches[i-1].start,end:Math.max(matches[i-1].end,matches[i].end)};
    matches.splice(i,1);
  }
  const first=matches[0],start=floor(Math.max(0,first.start-22)),end=ceil(Math.min(raw.length,first.end+56));
  const before=start?"…":"",text=before+raw.slice(start,end)+(end<raw.length?"…":"");
  const spans:SearchSpan[]=[],sourceSpans:SearchSpan[]=[];
  for(const m of matches){
    if(m.end<=end)spans.push({start:m.start-start+before.length,end:m.end-start+before.length});
    sourceSpans.push({start:original(m.start),end:original(m.end-1)+1});
  }
  return {text,spans,count,sourceStart:sourceSpans[0].start,sourceEnd:sourceSpans[0].end,sourceSpans};
  function original(pos:number){
    if(part.runs)for(const run of part.runs){
      if(pos<run.text.length)return part.offset+(run.at??0)+pos;
      pos-=run.text.length;
    }
    return part.offset+pos;
  }
}

function* positions(item:BoardObject,name:string):Places{
  const {id}=item;
  if(isCard(item)){yield* documentPositions(item);return;}
  switch(item.kind){
    case "text":yield* paragraphs(id,"text",item.text);break;
    case "shape":case "connector":{
      const label=value(item.label);
      const member=item.taskLinks?.[0];
      yield {id,kind:item.kind,field:"text",value:label,task:member??item.interaction?.task,group:member?.group};
      if(item.note)yield {id,kind:"note",field:"text",value:value(item.note),trail:branch(label)};
      break;
    }
    case "mindmap":yield* mindPositions(item);break;
    case "table":{
      const title=name?branch(value(name)):undefined;
      for(const [row,cells] of item.cells.entries())for(const [col,cell] of cells.entries()){
        const address=column(col)+(row+1);
        yield {id,kind:"cell",field:"text",value:value(cell.text),row,col,trail:branch(value(address),title),
          rowKey:item.bindingKeys?.rows[row],colKey:item.bindingKeys?.cols[col]};
      }
      break;
    }
    case "gantt":{
      const title=value(item.title),root=branch(title);
      yield {id,kind:"gantt",field:"title",value:title};
      const groups=yield* groupIndex(item),paths=new Map<Id,Trail>();
      for(const [row,task] of item.tasks.entries()){
        const trail=task.parentId?paths.get(task.parentId):root,part=value(task.text);
        yield {id,kind:"gantt",field:"text",value:part,task,row,taskId:task.id,group:groups.get(task.id),trail};
        paths.set(task.id,branch(part,trail));
      }
      break;
    }
    case "calendar":yield* calendarPositions(item);break;
    case "section":{
      const title=value(item.title);
      yield {id,kind:"section",field:"title",value:title};
      if(item.description)yield {id,kind:"section",field:"description",value:value(item.description),trail:branch(title)};
      break;
    }
    case "timer":if(item.title)yield {id,kind:"timer",field:"title",value:value(item.title)};break;
    case "attachment":yield {id,kind:"attachment",field:"title",value:value(item.name)};break;
  }
}

function column(index:number){
  let label="";
  for(let n=index+1;n>0;n=Math.floor((n-1)/26))label=String.fromCharCode(65+(n-1)%26)+label;
  return label;
}

function* groupIndex(item:BoardObject){
  const map=new Map<Id,Id>();
  for(const member of item.taskLinks??[]){
    if(member.group)map.set(member.key,member.group);
    if(map.size%128===0)yield;
  }
  return map;
}

function* mindPositions(map:MindMap):Places{
  const id=map.id,parents:{trail:Trail;foldedBy?:Id;names?:Map<string,{total:number;seen:number}>}[]=[];
  const groups=yield* groupIndex(map);
  for(const {topic,depth} of walkTopics(map)){
    const parent=parents[depth-1],part=value(topic.text);
    const same=parent?.names?.get(part.normalized.trim());
    const ordinal=same&&same.total>1?(++same.seen)+"/"+same.total:undefined;
    const common={id,topicId:topic.id,ordinal,foldedBy:parent?.foldedBy};
    const owner=topic.task?.owner??topic.work?.owner;
    const task=owner||topic.date||topic.endDate?{owner,date:topic.date,endDate:topic.endDate}:undefined;
    yield {...common,kind:"topic",field:"text",value:part,task,group:groups.get(topic.id),trail:parent?.trail};
    const trail=branch(part,parent?.trail);
    if(topic.note)yield {...common,kind:"note",field:"text",value:value(topic.note),trail};
    const names=topic.childIds.length>1?new Map<string,{total:number;seen:number}>():undefined;
    if(names)for(const [index,child] of topic.childIds.entries()){
      const key=normalize(map.topics[child].text.trim()),counter=names.get(key);
      if(counter)counter.total++;
      else names.set(key,{total:1,seen:0});
      if(index%128===127)yield;
    }
    parents[depth]={trail,foldedBy:parent?.foldedBy??(topic.collapsed?topic.id:undefined),names};
  }
  for(const summary of map.summaries??[]){
    yield {id,kind:"summary",field:"text",value:value(summary.text),summaryId:summary.id,trail:parents[0].trail};
  }
}

function* calendarPositions(item:CalendarObject):Places{
  const id=item.id,days=new Set([...Object.keys(item.entries),...Object.keys(item.holidays??{})]);
  const tasks=new Map<string,TaskMember[]>();
  for(const [i,task] of (item.taskLinks??[]).entries()){
    if(!task.date)continue;
    days.add(task.date);
    const bucket=tasks.get(task.date);
    if(bucket)bucket.push(task);
    else tasks.set(task.date,[task]);
    if(i%128===127)yield;
  }
  for(const day of [...days].sort()){
    const label=item.holidays?.[day],lines=item.entries[day];
    if(label)yield {id,kind:"calendar",day,field:"holiday",value:value(label),task:{date:day}};
    if(lines){
      let offset=0;
      for(const [row,raw] of lines.split("\n").entries()){
        const line=raw.trim(),{text}=calendarNote(line),start=offset;
        offset+=raw.length+1;
        if(line)yield {id,kind:"calendar",day,row,field:"text",value:value(text,start+raw.lastIndexOf(text)),task:{date:day}};
      }
    }
    for(const task of tasks.get(day)??[]){
      yield {id,kind:"calendar",day,key:task.key,field:"text",value:value(task.text!),task,group:task.group};
    }
  }
}

function* documentPositions(item:CardObject):Places{
  const {id,content,label}=item,{kind,ranking,title}=content;
  const heading=title?value(title):undefined;
  if(heading)yield {id,kind,field:"title",value:heading};
  if(ranking){
    const name=value(label),root=branch(name);
    if(label)yield {id,kind,field:"title",value:name};
    for(const [row,tier] of [...ranking.tiers,{name:"",items:ranking.pool}].entries()){
      const tierName=value(tier.name),trail=tier.name?branch(tierName,root):root;
      if(tier.name)yield {id,kind,field:"tier",value:tierName,trail:root,row};
      for(const [col,entry] of tier.items.entries()){
        yield {id,kind,field:"item",value:value(entry.text),trail,row,col};
      }
    }
  }else yield* paragraphs(id,kind,label,heading&&branch(heading));
}

/** Parse one physical line at a time so a long document can stop between paragraphs.
 * Inline runs keep the original offsets while stripping emphasis, list markers and link URLs. */
function* paragraphs(id:Id,kind:CardKind|"text",source:string,root?:Trail):Places{
  const headings:{level:number;trail:Trail}[]=[];
  let close:RegExp|undefined,offset=0,paragraph=0,lines=0;
  for(const line of normalizeBreaks(source).split("\n")){
    if(++lines%64===0)yield;
    const start=offset;
    offset+=line.length+1;
    if(!line.trim())continue;
    let part:Value,level=0;
    if(kind==="markdown"){
      if(close){
        if(close.test(line)){close=undefined;continue;}
        part=value(line,start);
      }else{
        const fence=/^ {0,3}(\x60{3,}|~{3,})/.exec(line);
        if(fence){
          close=new RegExp("^ {0,3}"+fence[1][0]+"{"+fence[1].length+",}\\s*$");
          continue;
        }
        const block=cardBlocks(line)[0];
        if(block.kind==="rule")continue;
        part=value(block.runs.map(run=>run.text).join(""),start,block.runs);
        if(block.kind==="heading")level=block.level!;
      }
    }else if(kind==="todo"){
      const text=parseTodos(line)[0]?.text;
      if(!text)continue;
      part=value(text,start+line.lastIndexOf(text));
    }else part=value(line,start);
    if(level)while(headings.length&&headings.at(-1)!.level>=level)headings.pop();
    const trail=headings.at(-1)?.trail??root;
    yield {id,kind,field:"text",value:part,trail,paragraph:++paragraph};
    if(level)headings.push({level,trail:branch(part,trail)});
    else if(kind==="sticky"&&paragraph===1)root=branch(part);
  }
}

import {bindMedia,mediaSize,type BoundRef} from "./markdown-media.ts";
import {MAX_CARD_TEXT} from "../core/card.ts";
import {initialTierBox,minimumTierBox,minimumTierHeight,tierPreset,isTierCard} from "./tier-list.ts";
import {formatTodos,parseTodos} from "./todo.ts";
import {calculatorLayout} from "./calculator-layout.ts";
import {layoutJsonBlock,type JsonControls} from "./json-layout.ts";
import {jsonViewSource,type JsonAction} from "./json-document.ts";
import type {CardKind,CardStyle} from "../core/card.ts";
import type {CardObject} from "../core/document.ts";
import {gridPoint} from "../core/geometry.ts";
import {gridCeiling,gridDimensions,GRID_STEP} from "../core/grid-metrics.ts";
import type {Point} from "../core/geometry.ts";
import {allocateId} from "../core/id.ts";
import {autoLabelInk,canvasThemes,contrastInk,diagramInk,labelSurface} from "../platform/theme.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import {standaloneFont,topicMeasureContext} from "../platform/text-metrics.ts";
import {formulaRevision,formulasActive,typesetFormula,type Formula} from "../platform/formulas.ts";
import {calloutTitle} from "../platform/obsidian/note-display.ts";
import {estimatedTextWidth,normalizeBreaks,textRows} from "./text-layout.ts";

export type InlineMark=Readonly<{kind:"bold"|"italic"|"strike"|"code"|"link"|"url"|"escape"|"math";open:string;close:string;url?:string}>;
export type Inline=Readonly<{text:string;at?:number;marks?:readonly InlineMark[];bold?:boolean;italic?:boolean;strike?:boolean;code?:boolean;math?:boolean;link?:string;fixedOffset?:true}>;
export type CardBlock=Readonly<{kind:"heading"|"paragraph"|"list"|"quote"|"code"|"math"|"space"|"rule";start:number;end:number;bodyStart:number;bodyEnd:number;runs:readonly Inline[];level?:number;marker?:string}>;
type Delimiter={char:string;start:number;end:number;length:number;both:boolean};
type InlineSpan={start:number;end:number;mark:InlineMark};
// Consume TeX before Markdown can interpret its underscores, escapes or stars.
// Dollar pairs cannot touch whitespace inside or start the next currency amount.
const inlineToken=/(\\\((?:\\[^()]|[^\\\x60\n])+\\\)|(?<!\$)\$(?!\s)(?:\\.|[^\\$\x60\n])+(?<!\s)\$(?![\d$]))|\\[!-/:-@[-\x60{-~]|\x60([^\x60\n]+)\x60|\[([^[\]\n]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)|\*+|_+|~{2,}/g;
const punctuation=/[\p{P}\p{S}]/u;
const urlText=/(?:https?:\/\/|www\.)[^\s<>"'`，。；：！？、（）【】《》“”‘’「」…]+/;
const stickyUrl=new RegExp("(?<![a-z0-9_@./-])"+urlText.source,"gi");
const markdownToken=new RegExp(inlineToken.source+"|(?<![a-z0-9@./-])(?<url>"+urlText.source+")","gi");

function inlineRuns(text:string,at:number,inherited:readonly InlineMark[]=[]):Inline[]{
  const open:Delimiter[]=[],spans:InlineSpan[]=[];
  // Closing delimiters match the nearest compatible opener. A run of three
  // asterisks may close both emphasis and strong emphasis at the same boundary.
  const bottoms=new Map<string,number>();
  // Match URLs before interpreting their path or query as emphasis. Explicit
  // link labels are parsed recursively and must never contain a second link.
  const tokens=new RegExp(inherited.length?inlineToken:markdownToken);
  for(let token; (token=tokens.exec(text));){
    const raw=token[0],index=token.index;
    if(token.groups?.url){
      link(raw,index);
      continue;
    }
    if(token[1]||raw[0]==="\\"||token[2]||token[3]){
      const mark:InlineMark=token[1]?{kind:"math",open:"",close:""}:raw[0]==="\\"?{kind:"escape",open:"\\",close:""}:
        token[2]?{kind:"code",open:raw[0],close:raw[0]}:{kind:"link",open:"[",close:"]("+token[4]+")",url:token[4]};
      spans.push({start:index,end:index+raw.length,mark});continue;
    }
    delimiter(raw,index);
  }
  const marks=[...inherited],runs:Inline[]=[];
  function append(start:number,end:number){
    if(start===end&&text.length)return;
    const flags:Record<string,string|boolean>={};
    for(const m of marks)flags[m.kind==="url"?"link":m.kind]=m.url??true;
    runs.push({text:text.slice(start,end),at:at+start,...(marks.length?{marks:[...marks],...flags}:{})});
  }
  const events=spans.flatMap(s=>[{at:s.start,opening:true,mark:s.mark},{at:s.end-s.mark.close.length,opening:false,mark:s.mark}]).sort((a,b)=>a.at-b.at);
  let cursor=0;
  for(const e of events){
    if(e.at>cursor){
      if(marks.at(-1)?.kind==="link")runs.push(...inlineRuns(text.slice(cursor,e.at),at+cursor,marks));
      else append(cursor,e.at);
    }
    if(e.opening)marks.push(e.mark);else marks.pop();
    cursor=e.at+(e.opening?e.mark.open.length:e.mark.close.length);
  }
  if(cursor<text.length||!runs.length)append(cursor,text.length);
  return runs;

  function link(raw:string,index:number){
    if(text[index-1]==="_"&&open.at(-1)?.end!==index)return;
    let url=trimUrlEnd(raw);
    // Leave closing emphasis and any following punctuation for the next token.
    for(let i=open.length-1;i>=0;i--){
      const d=open[i],length=d.end-d.start;
      if(length>=url.length||!url.endsWith(d.char.repeat(length)))break;
      url=url.slice(0,-length);
    }
    if(url.length<raw.length)url=trimUrlEnd(url);
    if(stickyLinkHref(url)){
      tokens.lastIndex=index+url.length;
      spans.push({start:index,end:tokens.lastIndex,mark:{kind:"url",open:"",close:"",url}});
    }
  }

  function delimiter(raw:string,index:number){
    const char=raw[0],before=text[index-1]??" ",after=text[index+raw.length]??" ";
    const left=!/\s/.test(after)&&(!punctuation.test(after)||/\s/.test(before)||punctuation.test(before));
    const right=!/\s/.test(before)&&(!punctuation.test(before)||/\s/.test(after)||punctuation.test(after));
    const canOpen=left&&(char!=="_"||!right||punctuation.test(before)),canClose=right&&(char!=="_"||!left||punctuation.test(after));
    let start=index;const end=index+raw.length;
    if(canClose)start=closeDelimiter(raw,index,char,canOpen);
    if(canOpen&&end-start>=(char==="~"?2:1))open.push({char,start,end,length:raw.length,both:canClose});
  }

  function closeDelimiter(raw:string,index:number,char:string,canOpen:boolean){
    let start=index;const end=index+raw.length;
    const key=char+Number(canOpen)+raw.length%3;
    while(end-start>=(char==="~"?2:1)){
      let i=open.length-1;
      for(;i>=0&&open[i].start>=(bottoms.get(key)??0);i--){
        const d=open[i];
        if(d.char===char&&!(char!=="~"&&(canOpen||d.both)&&(d.length+raw.length)%3===0&&(raw.length%3!==0||d.length%3!==0)))break;
      }
      if(i<0||open[i].start<(bottoms.get(key)??0)){bottoms.set(key,index);break;}
      const d=open[i],n=Math.min(d.end-d.start,end-start)>=2?2:1,delimiter=char.repeat(n);
      spans.push({start:d.end-n,end:start+n,mark:{kind:char==="~"?"strike":n===2?"bold":"italic",open:delimiter,close:delimiter}});
      d.end-=n;start+=n;open.length=i+(d.end-d.start>=(char==="~"?2:1)?1:0);
    }
    return start;
  }
}
const fence=/^ {0,3}(`{3,}|~{3,})(.*)$/;
// Keep the source intact, including indentation and line breaks around display math.
export function formulaRange(text:string){
  const raw=text.trim(),n=raw.startsWith("$")&&!raw.startsWith("$$")?1:2;
  const body=raw.slice(n,-n),start=text.indexOf(raw)+n+body.length-body.trimStart().length;
  return {start,end:start+body.trim().length};
}
export function formulaFor(text:string,display:boolean){
  if(!formulasActive())return null;
  const {start,end}=formulaRange(text);
  return typesetFormula(text.slice(start,end),display);
}
function displayEnd(lines:string[],i:number){
  const open=lines[i].trimStart(),close=open.startsWith("$$")?"$$":open.startsWith("\\[")?"\\]":undefined;
  if(!close)return;
  const body=open.slice(2).trimEnd();
  if(body.endsWith(close)&&body.length>2)return i;
  if(body)return;
  for(let j=i+1;j<lines.length;j++){
    if(lines[j].trim()===close)return j;
    if(fence.test(lines[j])||/^\s*(?:\$\$|\\\[)/.test(lines[j]))break;
  }
}
/** Offsets address the LF-normalized source, including authored prefixes and fence lines. */
export function cardBlocks(source:string):CardBlock[]{
  const lines=source.split("\n"),blocks:CardBlock[]=[];
  let offset=0,i=0;
  while(i<lines.length){
    const line=lines[i++],start=offset;offset+=line.length+1;
    const opening=fence.exec(line);
    if(opening){
      const body:string[]=[],close=new RegExp("^ {0,3}"+opening[1][0]+"{"+opening[1].length+",}\\s*$");
      while(i<lines.length){const row=lines[i++];offset+=row.length+1;if(close.test(row))break;body.push(row);}
      const text=body.join("\n"),bodyStart=Math.min(offset-1,start+line.length+1);
      blocks.push({kind:"code",start,end:offset-1,bodyStart,bodyEnd:bodyStart+text.length,runs:[{text,at:bodyStart,code:true}]});continue;
    }
    const last=displayEnd(lines,i-1);
    if(last!==undefined){
      while(i<=last)offset+=lines[i++].length+1;
      const end=offset-1,text=source.slice(start,end);
      blocks.push({kind:"math",start,end,bodyStart:start,bodyEnd:end,runs:[{text,at:start,math:true}]});continue;
    }
    // A thematic break wins over a spaced list marker or inline emphasis.
    if(/^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line)){
      const end=offset-1;
      blocks.push({kind:"rule",start,end,bodyStart:start,bodyEnd:end,runs:[{text:line,at:start}]});continue;
    }
    const heading=/^ {0,3}(#{1,6})[ \t]+(.*)$/.exec(line);
    const list=/^([ \t]*)([-*+]|\d+[.)])[ \t]+(.*)$/.exec(line);
    const quote=/^ {0,3}>[ \t]?(.*)$/.exec(line);
    const body=heading?.[2]??list?.[3]??quote?.[1]??line,end=offset-1,bodyStart=end-body.length;
    const base={start,end,bodyStart,bodyEnd:end,runs:inlineRuns(body,bodyStart)};
    if(heading)blocks.push({...base,kind:"heading",level:heading[1].length});
    else if(list)blocks.push({...base,kind:"list",marker:/^\d/.test(list[2])?list[2]:"•",level:Math.min(8,Math.floor(list[1].replace(/\t/g,"  ").length/2))});
    else if(quote)blocks.push({...base,kind:"quote"});
    else blocks.push({...base,kind:line.trim()?"paragraph":"space"});
  }
  return blocks;
}
export const cardName=(kind:CardKind)=>kind==="tier"?"分档榜单":kind==="todo"?"待办清单":kind==="calculator"?"计算卡片":kind==="sticky"?"便签":"Markdown 文档";
export const cardPlaceholders={tier:"从夯到拉",todo:"添加待办",calculator:"输入算式或变量，如 人数 = 30",sticky:"写点什么…",markdown:"输入或粘贴 Markdown…"} as const;
// Stickies keep their literal source, including Markdown syntax and UTF-16 offsets.
function trimUrlEnd(raw:string){
  const pairs:Record<string,string>={")":"(","]":"[","}":"{"};
  const balance:Record<string,number>={"(":0,"[":0,"{":0};
  for(const c of raw){
    if(c in balance)balance[c]++;
    else if(pairs[c])balance[pairs[c]]--;
  }
  let end=raw.length;
  while(end){
    const c=raw[end-1],open=pairs[c];
    if(open&&balance[open]<0)balance[open]++;
    else if(!/[.,;:!?]/.test(c))break;
    end--;
  }
  return raw.slice(0,end);
}
export function stickyLinkHref(text:string):string|undefined{
  const www=/^www\./i.test(text);
  if(!www&&!/^https?:\/\/[^/?#]/i.test(text))return;
  if(text.length>8192||/[\\\s\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(text))return;
  let url:URL;
  try{url=new URL(www?"https://"+text:text);}catch{return;}
  if(!url.hostname||url.username||url.password||url.href.length>8192)return;
  if(www&&!/^www\.[^.]+\..+/i.test(url.hostname))return;
  return url.href;
}
function stickyRuns(text:string,start:number):Inline[]{
  const runs:Inline[]=[];
  let from=0;
  for(const match of text.matchAll(stickyUrl)){
    const link=trimUrlEnd(match[0]);
    if(!stickyLinkHref(link))continue;
    if(from<match.index)runs.push({text:text.slice(from,match.index),at:start+from});
    runs.push({text:link,link,at:start+match.index});
    from=match.index+link.length;
  }
  if(!runs.length||from<text.length)runs.push({text:text.slice(from),at:start+from});
  return runs;
}
function stickyBlocks(source:string):CardBlock[]{
  let start=0;
  return source.split("\n").map(text=>{
    const at=start,end=at+text.length;start=end+1;
    return {kind:"paragraph",start:at,end,bodyStart:at,bodyEnd:end,runs:stickyRuns(text,at)};
  });
}
export function cardTitle(item:CardObject){
  if(item.content.kind==="calculator"||item.content.kind==="todo")return item.content.title?.trim()||cardName(item.content.kind);
  const first=item.label.trimStart().split("\n",1)[0]??"";
  if(item.content.kind==="tier"||item.content.kind==="sticky")return first||cardName(item.content.kind);
  return cardBlocks(first)[0].runs.map(r=>r.text).join("").trim()||cardName(item.content.kind);
}
function cardSurface(item:CardObject,theme:WorkspaceTheme,backdrop?:string){
  return item.fill==="transparent"&&backdrop?backdrop:labelSurface(item.fill,theme);
}
export function cardInk(item:CardObject,theme:WorkspaceTheme,backdrop?:string){
  return ((item.content.kind!=="sticky"||isPlainSticky(item))&&item.content.color)||diagramInk(cardSurface(item,theme,backdrop),theme);
}
export function cardPlaceholderInk(item:CardObject,theme:WorkspaceTheme,backdrop?:string){
  const surface=cardSurface(item,theme,backdrop);
  return autoLabelInk(canvasThemes[contrastInk(surface)==="#fff"?"dark":"light"].mutedInk,surface);
}
export const cardPadding=(kind:CardKind,width:number,size:number)=>Math.min(width*.14,kind==="markdown"?Math.max(20,size*1.75):Math.max(12,size*.9));
export const cardLineHeight=1.5;
export const formulaGap=(display:boolean)=>display?.45:.15;
export const codeBlockOutset=(padding:number)=>Math.min(18,padding*.8);
export function blockSize(block:CardBlock&{note?:true},base:number){
  if(block.note&&block.kind==="heading"&&(block.level===1||block.level===2))return base*(block.level===1?1.6:1.4);
  return base*(block.kind==="heading"?[1,2,1.55,1.28,1.13,1.05,1][block.level??1]:block.kind==="code"?.91:1);
}
export function runFont(style:CardStyle,block:CardBlock,run:Inline){
  const size=blockSize(block,style.fontSize),weight=run.bold||block.kind==="heading"?700:style.fontWeight??400;
  if(run.code)return (style.italic||run.italic?"italic ":"")+weight+" "+size+'px Consolas, "Cascadia Mono", monospace';
  return standaloneFont(size,{fontFamily:style.fontFamily,fontWeight:weight,italic:style.italic||run.italic});
}
export type NoteAccent="example"|"info"|"tip"|"success"|"question"|"warning"|"danger"|"quote"|"note";
export type CardGlyphs=Readonly<{color?:string;result?:string;text:string;at:number;marker?:true;x:number;baseline:number;width:number;font:string;size:number;link?:string;autoLink?:true;strike?:boolean;underline?:boolean;formula?:Formula;
  accent?:NoteAccent|"link";symbol?:NoteAccent|"checked"|"unchecked";fixedOffset?:true}>;
type Band=Readonly<{x:number;y:number;width:number;height:number}>&(
  Readonly<{kind:"quote"|"rule"|"leader";accent?:"link"}>|Readonly<{kind:"callout";accent:NoteAccent;radius:number}>|
  Readonly<{kind:"icon";path:string}>|Readonly<{kind:"code";bodyStart:number;bodyEnd:number;rightPadding:number;json?:JsonControls}>
);
export type MediaBox=BoundRef&{x:number;y:number;width:number;height:number;image:boolean};
export type CardLayout=Readonly<{media?:readonly MediaBox[];glyphs:readonly CardGlyphs[];bands:readonly Band[];height:number;hasMath?:true;hasJson?:true;hasNote?:true;blocks:readonly {start:number;top:number;bottom:number}[]}>;
function cardMeasure(ctx:CanvasRenderingContext2D|undefined,font:string,size:number){
  if(ctx)ctx.font=font;
  const measure=ctx?(s:string)=>ctx.measureText(s).width:(s:string)=>estimatedTextWidth(s,size);
  return (text:string,x=0)=>{
    if(!text.includes("\t"))return measure(text);
    // Canvas treats a tab as one space. Match the editor's eight-space tab stops
    // without expanding the original source or changing its selection offsets.
    const step=measure(" ")*8||size*4;
    let end=x;
    for(const [i,part] of text.split("\t").entries()){
      if(i)end+=step-end%step;
      end+=measure(part);
    }
    return end-x;
  };
}
export function listSpacing(block:CardBlock,style:CardStyle,available:number){
  const size=style.fontSize,marker=block.marker??"",font=runFont(style,block,{text:marker});
  const width=cardMeasure(topicMeasureContext(),font,size)(marker);
  const gap=Math.max(size*1.4,width+size*.35);
  const indent=Math.min(gap+size*(.1+(block.level??0)),Math.max(0,available-size));
  return {indent,x:Math.max(0,indent-gap),width,font};
}
/** Match each browser line box, including the heading weight and monospace code face. */
function blockAscent(ctx:CanvasRenderingContext2D|undefined,style:CardStyle,block:CardBlock,size:number,line:number){
  if(ctx){
    ctx.font=runFont(style,block,{text:"",code:block.kind==="code"});
    const {fontBoundingBoxAscent:up,fontBoundingBoxDescent:down}=ctx.measureText("国Mg");
    if(Number.isFinite(up+down))return Math.floor((line+up-down)/2);
  }
  return (line-size)/2+size*.85;
}
const cache=new WeakMap<CardStyle,{label:string;width:number;context?:CanvasRenderingContext2D;layout:CardLayout;revision:number}>();

// Keep the actual note Markdown for editing, fingerprints, export and
// navigation. Each visible fragment still addresses its original UTF-16 range.
function noteRun(run:Inline):Inline[] {
  if(run.at===undefined||run.code||run.math||run.link||!run.text.includes("["))return [run];
  const parts:Inline[]=[];
  const append=(start:number,end:number,link?:string)=>{
    if(end>start)parts.push({...run,at:run.at!+start,text:run.text.slice(start,end),...(link&&{link})});
  };
  let from=0;
  for(const match of run.text.matchAll(/(?<!\\)!?\[\[([^\[\]|]+)(?:\|([^\[\]|]+))?\]\]/gu)){
    const end=match.index+match[0].length;
    append(from,match.index);
    const target=match[1],name=match[2]||target.slice(target.lastIndexOf("/")+1);
    const start=end-2-name.length;
    append(start,end-2-(!match[2]&&/\.md$/i.test(name)?3:0),target);
    from=end;
  }
  if(!from)return [run];
  append(from,run.text.length);
  return parts;
}

type LayoutBlock=CardBlock&{ref?:BoundRef;note?:true;task?:{done:boolean;at:number};
  callout?:{accent:NoteAccent;title:boolean;last:boolean}};

function calloutAccent(type:string):NoteAccent{
  switch(type.toLowerCase()){
    case "example":return "example";
    case "abstract":case "summary":case "tldr":case "info":case "todo":return "info";
    case "tip":case "hint":case "important":return "tip";
    case "success":case "check":case "done":return "success";
    case "question":case "help":case "faq":return "question";
    case "warning":case "caution":case "attention":return "warning";
    case "failure":case "fail":case "missing":case "danger":case "error":case "bug":return "danger";
    case "quote":case "cite":return "quote";
    default:return "note";
  }
}

function noteBody(row:CardBlock,label:string):LayoutBlock{
  if(row.kind==="code"||row.kind==="math")return row;
  let raw=label.slice(row.bodyStart,row.bodyEnd);
  // Lists within a quote share its gutter. Keep their original row boundaries.
  const list=row.kind==="quote"&&/^([ \t]*)([-*+]|\d+[.)])[ \t]+/.exec(raw);
  if(list){
    row={...row,bodyStart:row.bodyStart+list[0].length,level:Math.min(8,Math.floor(list[1].replace(/\t/g,"  ").length/2)),
      marker:/^\d/.test(list[2])?list[2]:"•"};
    raw=raw.slice(list[0].length);
  }
  // Older snapshots already replaced the Markdown prefix with a Unicode box.
  const task=row.kind!=="heading"&&/^([ \t]*)(?:\[([xX ])\](?![(\[:])|([☑☐]))[ \t]*/.exec(raw);
  if(task){
    const done=task[3]?task[3]==="☑":task[2]!==" ",bodyStart=row.bodyStart+task[0].length;
    const runs=inlineRuns(raw.slice(task[0].length),bodyStart).flatMap(noteRun);
    return {...row,bodyStart,note:true,marker:row.marker==="•"?undefined:row.marker,
      task:{done,at:row.bodyStart+task[1].length},
      runs:done?runs.map(run=>({...run,strike:true})):runs};
  }
  return {...row,note:true,runs:(list?inlineRuns(raw,row.bodyStart):row.runs).flatMap(noteRun)};
}

function* noteBlocks(rows:CardBlock[],label:string):Generator<LayoutBlock>{
  const header=(row?:CardBlock)=>row?.kind==="quote"&&
    /^[ \t]*\[!([\p{L}\p{N}_-]+)(?:\|[^\[\]]*)?\](?![(\[:])[+-]?[ \t]*/u.exec(label.slice(row.bodyStart,row.bodyEnd));
  let accent:NoteAccent|undefined,title=header(rows[0]);
  for(const [i,row] of rows.entries()){
    const next=rows[i+1],following=header(next);
    let block:LayoutBlock;
    if(title){
      accent=calloutAccent(title[1]);
      const bodyStart=row.bodyStart+title[0].length;
      const runs=bodyStart===row.bodyEnd?[{text:calloutTitle(title[1]),at:row.bodyStart,fixedOffset:true as const}]:
        inlineRuns(label.slice(bodyStart,row.bodyEnd),bodyStart).flatMap(noteRun);
      block={...row,note:true,bodyStart,runs:runs.map(run=>({...run,bold:true}))};
    }else block=noteBody(row,label);
    if(!next&&row.kind==="quote"&&block.runs[0]?.link)
      block={...block,runs:[{text:"来源 · ",at:row.start,fixedOffset:true},...block.runs]};
    if(accent){
      const last=next?.kind!=="quote"||!!following;
      block.callout={accent,title:!!title,last};
      if(last)accent=undefined;
    }
    yield block;
    title=following;
  }
}

function firstNoteRow(rows:CardBlock[]){
  // A full note can begin with its own heading. Keep that authored heading
  // and its source offsets when the generated title would duplicate it.
  let i=1;
  while(rows[i]?.kind==="space")i++;
  const title=(row:CardBlock)=>row.runs.map(run=>run.text).join("").trim();
  return rows[i]?.kind==="heading"&&title(rows[i])===title(rows[0])?i:0;
}

// Split around each media block without changing the authored source offsets.
function* layoutBlocks(label:string,style:CardStyle):Generator<LayoutBlock>{
  const rows=style.kind==="sticky"?stickyBlocks(label):cardBlocks(label);
  const note=style.kind==="markdown"&&!style.media?.length&&label.startsWith("### ")&&
    label.endsWith("]]")&&/\n\n> \[\[[^\r\n\[\]]+\]\]$/.test(label);
  if(note){
    const first=firstNoteRow(rows);
    yield* noteBlocks(first?rows.slice(first):rows,label);
    return;
  }
  const refs=bindMedia(label,rows,style.media);
  let i=0;
  for(const row of rows){
    if(!refs[i]||refs[i].from>=row.end){yield row;continue;}
    let start=row.bodyStart;
    while(refs[i]&&refs[i].from<row.end){
      const ref=refs[i++];
      if(ref.from<start)continue;
      const before=label.slice(start,ref.from);
      if(before.trim())yield {...row,start,end:ref.from,bodyStart:start,bodyEnd:ref.from,runs:inlineRuns(before,start)};
      yield {...row,kind:"paragraph",start:ref.from,end:ref.to,bodyStart:ref.from,bodyEnd:ref.to,ref,runs:[]};
      start=ref.to;
    }
    const tail=label.slice(start,row.bodyEnd);
    if(tail.trim())yield {...row,kind:"paragraph",start,bodyStart:start,runs:inlineRuns(tail,start)};
  }
}
function blockSpacing(block:LayoutBlock,style:CardStyle,size:number,width:number,pad:number){
  const available=width-2*pad;
  const inside=block.callout?Math.min(size*1.4,Math.max(0,(available-2*size)/4)):0;
  const inset=block.callout?inside:block.kind==="quote"&&block.note?size*1.35:
    block.kind==="code"||block.kind==="quote"?size*.8:0;
  const symbol=block.task||block.callout?.title;
  const gap=symbol?Math.min(size*1.45,Math.max(0,available-inside-size)):0;
  // Reserve the checkbox and gutters before clamping nested list indentation.
  const marker=block.marker?listSpacing(block,style,available-inside-inset-gap):undefined;
  const indent=marker?.indent??(block.task?size*(block.level??0):0);
  const left=pad+Math.min(indent+inset+gap,Math.max(0,available-inside-size));
  if(marker&&block.note)marker.x=Math.max(-inset,Math.min(marker.x,left-pad-inset-gap-marker.width-size*.25));
  const room=Math.max(1,width-pad-left-inside-(block.kind==="code"?size*.6:0));
  return {marker,left,room,inset,gap};
}

export function cardLayout(item:Pick<CardObject,"content"|"width"|"label">):CardLayout{
  const {width,content:style,label}=item,ctx=topicMeasureContext(),cached=cache.get(style);
  const revision=style.kind==="markdown"?formulaRevision:0;
  if(cached?.label===label&&cached.width===width&&cached.context===ctx&&(!cached.layout.hasMath||cached.revision===revision))return cached.layout;
  if(style.kind==="calculator"){
    const layout=calculatorLayout(item,ctx);
    cache.set(style,{label,width,context:ctx,layout,revision});return layout;
  }
  const pad=cardPadding(style.kind,width,style.fontSize),glyphs:CardGlyphs[]=[],bands:Band[]=[],blocks:{start:number;top:number;bottom:number}[]=[];
  const codeOutset=codeBlockOutset(pad),ascents=new Map<number,number>();
  let y=pad,calloutTop=0,hasMath=false,hasJson=false,hasNote=false;
  const media:MediaBox[]=[];
  for(const block of layoutBlocks(label,style)){
    if(block.note)hasNote=true;
    layoutBlock(block);
  }
  const layout:CardLayout={glyphs,bands,blocks,...(media.length?{media}:{}),height:Math.ceil(y+pad),
    ...(hasMath?{hasMath:true}:{}),...(hasJson?{hasJson:true}:{}),...(hasNote?{hasNote:true}:{})};
  cache.set(style,{label,width,context:ctx,layout,revision});return layout;

  function layoutBlock(block:LayoutBlock){
    const size=blockSize(block,style.fontSize),line=size*(block.kind==="heading"?1.28:cardLineHeight);
    const {marker,left,room,inset,gap}=blockSpacing(block,style,size,width,pad);
    // Reuse the card padding for the control so existing cards keep their wrap width and height.
    const textLeft=block.kind==="code"?left-codeOutset/2:left;
    const top=y;
    if(block.ref){
      layoutMedia(block.ref);
      return;
    }

    function layoutMedia(ref:NonNullable<typeof block.ref>){
      const image=!!ref.media.width&&ref.embed;
      const dims=image?mediaSize(ref,room):{width:room,height:line*1.65};
      const x=pad+(room-dims.width)*(style.align==="right"?1:style.align==="center"?.5:0);
      media.push({...ref,...dims,x,y:y+4,image});
      if(!image){
        const font=runFont(style,block,{text:"",bold:true}),measure=cardMeasure(ctx,font,size);
        let text="↓ "+ref.media.name;
        if(measure(text)>room){
          let low=0,high=text.length;
          while(low<high){const mid=Math.ceil((low+high)/2);if(measure(text.slice(0,mid)+"…")>room)high=mid-1;else low=mid;}
          text=text.slice(0,low).toWellFormed()+"…";
        }
        glyphs.push({text,at:ref.from,x,baseline:y+4+dims.height/2+size*.32,width:Math.min(measure(text),room),font,size,underline:true});
      }
      y+=dims.height+8;blocks.push({start:block.start,top,bottom:y});
    }
    if(block.kind==="space"){y+=line*.58;blocks.push({start:block.start,top,bottom:y});return;}
    if(block.kind==="rule"){
      const height=Math.max(1,size/16);
      bands.push({kind:"rule",x:pad,y:top+(line-height)/2,width:room,height});
      y+=line;blocks.push({start:block.start,top,bottom:y});return;
    }
    if(block.kind==="heading"&&y>pad)y+=size*.23;
    if(block.kind==="code"){
      const font=runFont(style,block,{text:"",code:true});
      const bottom=layoutJsonBlock(label,block,{x:pad-codeOutset,y:top+2,width:width-2*(pad-codeOutset)},
        font,size,cardMeasure(ctx,font,size),glyphs,bands);
      if(bottom!==undefined){hasJson=true;y=bottom+2;blocks.push({start:block.start,top,bottom:y});return;}
      y+=size*.5;
    }
    // A level-six heading and the body share a font size but use different line boxes.
    const ascent=ascents.get(line)??blockAscent(ctx,style,block,size,line);
    ascents.set(line,ascent);
    let x=0,lineStart=glyphs.length,above=0,below=0;
    function endLine(){
      const shift=block.kind==="math"||style.align==="center"?(room-x)/2:style.align==="right"?room-x:0;
      if(above||shift>0)for(let j=lineStart;j<glyphs.length;j++){
        const g=glyphs[j];glyphs[j]={...g,x:g.x+(g.marker&&!block.note?0:Math.max(0,shift)),baseline:g.baseline+above};
      }
      y+=line+above+below;x=above=below=0;lineStart=glyphs.length;
    }
    startNoteRow();
    for(const run of block.runs)layoutRun(run);
    endLine();

    function startNoteRow(){
      const {task,callout}=block;
      if(callout?.title){calloutTop=y;y+=size*.7;}
      if(marker&&block.marker){
        const at=block.note&&block.marker!=="•"?label.indexOf(block.marker,block.start):block.bodyStart;
        glyphs.push({text:block.marker,at,marker:true,x:pad+inset+marker.x,
          baseline:y+ascent,width:marker.width,font:marker.font,size});
      }
      if(!gap)return;
      const symbol=task?(task.done?"checked":"unchecked"):callout!.accent;
      glyphs.push({symbol,text:task?(task.done?"☑":"☐"):"",at:task?.at??block.start,
        ...(task&&{marker:true}),x:left-gap,baseline:y+ascent,width:Math.min(size*1.1,gap),
        font:runFont(style,block,{text:""}),size});
    }

    function layoutRun(run:Inline){
      const font=runFont(style,block,run);
      let at=run.at??block.bodyStart;
      if(run.math)hasMath=true;
      const formula=run.math&&formulaFor(run.text,block.kind==="math");
      if(formula){
        const scale=Math.min(size/1000,room/formula.width),w=formula.width*scale;
        if(x>0&&x+w>room)endLine();
        const gap=size*formulaGap(block.kind==="math");
        above=Math.max(above,-formula.top*scale+gap-ascent);
        below=Math.max(below,(formula.height+formula.top)*scale+gap-(line-ascent));
        glyphs.push({text:run.text,at,x:textLeft+x,baseline:y+ascent,width:w,font,size,formula});
        x+=w;return;
      }
      const measure=cardMeasure(ctx,font,size);
      const autoLink=run.link&&(style.kind==="sticky"||run.marks?.some(m=>m.kind==="url"));
      const accent=block.note&&run.link?"link":block.callout?.title?block.callout.accent:undefined;
      const add=(s:string,w:number)=>{
        glyphs.push({text:s,at,x:textLeft+x,baseline:y+ascent,width:w,font,size,
          ...(autoLink?{autoLink:true as const}:{}),...(accent&&{accent}),...(run.fixedOffset&&{fixedOffset:true}),
          ...(run.link?{link:run.link}:{}),...(run.strike||style.strike?{strike:true}:{}),...(style.underline?{underline:true}:{})});
        x+=w;
        if(!run.fixedOffset)at+=s.length;
      };
      const paintRow=(row:string)=>{
        for(const word of row.match(/\t|[^\S\t]+|\S+/gu)??[])add(word,measure(word,x));
      };
      // Keep CJK, punctuation and Latin letters together while choosing breaks.
      // Explicit newlines consume a source offset, visual wraps do not.
      for(const [i,paragraph] of run.text.split("\n").entries()){
        if(i){endLine();at++;}
        if(!paragraph)continue;
        const w=measure(paragraph,x);
        if(x+w<=room){paintRow(paragraph);continue;}
        const rows=textRows(paragraph,room,size,{measure,wordWrap:true,firstLineWidth:room-x});
        for(const [j,row] of rows.entries()){if(j)endLine();paintRow(row);}
      }
    }
    if(block.kind==="code"){
      y+=size*.5;
      const right=width-pad+codeOutset;
      bands.push({kind:"code",x:pad-codeOutset,y:top+2,width:width-2*(pad-codeOutset),height:y-top-4,
        bodyStart:block.bodyStart,bodyEnd:block.bodyEnd,rightPadding:right-textLeft-room});
    }
    finishQuote();
    blocks.push({start:block.start,top,bottom:y});

    function finishQuote(){
      const {callout}=block;
      if(!callout){
        if(block.kind==="quote")bands.push({kind:"quote",x:pad,y:top,width:Math.max(2,size*.15),height:y-top,
          ...(block.note&&{accent:"link" as const})});
        return;
      }
      if(callout.title&&!callout.last)y+=size*.7;
      if(callout.last){
        y+=size;
        bands.push({kind:"callout",x:pad,y:calloutTop,width:width-2*pad,height:y-calloutTop,
          radius:Math.min(10,size*.5),accent:callout.accent});
      }
    }
  }
}
/** Editor hints use normal card wrapping and alignment without changing the object's content or size. */
export type CardHints=Readonly<Record<keyof typeof cardPlaceholders,string>>;
export function cardDisplayLayout(item:CardObject,hints:CardHints=cardPlaceholders):CardLayout{
  if(item.content.kind==="calculator")return cardLayout(item);
  return cardLayout(item.label?item:{...item,label:hints[item.content.kind]});
}
/** Top of the caret's visual row inside a sticky's text area, excluding paper padding. */
export function stickyRowTop(item:CardObject,offset:number){
  const {blocks,glyphs}=cardLayout(item);
  const block=blocks.findLast(b=>b.start<=offset);
  if(!block)return 0;
  const run=glyphs.findLast(g=>g.at<=offset);
  const line=item.content.fontSize*cardLineHeight;
  const wrapped=run&&run.at>=block.start?Math.floor((run.baseline-block.top)/line):0;
  return block.top-blocks[0].top+wrapped*line;
}
/** Only painted link runs are clickable. A wrapped URL retains its full original text. */
export function stickyLinkAt(item:CardObject,point:Point):string|undefined{
  if(!item.label||point.x<0||point.y<0||point.x>=item.width||point.y>=item.height)return;
  for(const g of cardLayout(item).glyphs){
    if(g.autoLink&&point.x>=g.x&&point.x<g.x+g.width&&point.y>=g.baseline-g.size*1.1&&point.y<g.baseline+g.size*.4)return g.link;
  }
}
/** A source position under the painted glyphs, in the card's own coordinates. */
export function cardOffsetAt(item:CardObject,point:Point,inkOnly=false):number|undefined{
  const layout=cardDisplayLayout(item),row=layout.blocks.find(b=>point.y<b.bottom)??layout.blocks.at(-1);
  const ref=layout.media?.find(m=>point.x>=m.x&&point.x<=m.x+m.width&&point.y>=m.y&&point.y<=m.y+m.height);
  if(ref)return ref.from;
  if(!inkOnly&&row&&point.y>=row.bottom)return item.label.length;
  let nearest:CardGlyphs|undefined,best=Infinity;
  for(const glyph of layout.glyphs){
    if(glyph.marker&&item.content.kind==="calculator"||row&&(glyph.baseline<row.top||glyph.baseline>row.bottom))continue;
    const dx=Math.max(0,glyph.x-point.x,point.x-glyph.x-glyph.width);
    const f=glyph.formula,scale=f?glyph.width/f.width:0;
    const dy=f?Math.max(0,glyph.baseline+f.top*scale-point.y,point.y-glyph.baseline-(f.top+f.height)*scale):
      Math.abs(point.y-(glyph.baseline-glyph.size*.32));
    if(inkOnly&&(dx>2||dy>glyph.size*.7))continue;
    const distance=Math.max(0,dy-glyph.size*.5)*item.width+dx;
    if(distance<best){nearest=glyph;best=distance;}
  }
  if(!nearest)return inkOnly?undefined:row?.start??0;
  if(!item.label)return 0;
  return glyphOffset(nearest,point);
}

function glyphOffset(g:CardGlyphs,point:Point){
  if(g.formula)return g.at+formulaRange(g.text).end;
  if(g.marker||g.fixedOffset||point.x<=g.x)return g.at;
  if(point.x>=g.x+g.width)return g.at+g.text.length;
  if(g.text==="\t")return g.at+Number(point.x>=g.x+g.width/2);
  const ctx=topicMeasureContext();if(ctx)ctx.font=g.font;
  const measure=(n:number)=>ctx?ctx.measureText(g.text.slice(0,n)).width:estimatedTextWidth(g.text.slice(0,n),g.size);
  let last=0,left=0;
  for(const {index,segment} of cardGraphemes.segment(g.text)){
    const end=index+segment.length,right=measure(end);
    if(point.x-g.x<(left+right)/2)return g.at+last;
    last=end;left=right;
  }
  return g.at+last;
}
const cardGraphemes=new Intl.Segmenter(undefined,{granularity:"grapheme"});
export const minimumCardWidth=(kind:CardKind)=>kind==="tier"?minimumTierBox.width:kind==="todo"?minimumTodoBox.width:kind==="calculator"?336:kind==="markdown"?160:84;
export const initialStickyBox=gridDimensions(10,9);
export const initialDocumentBox=gridDimensions(21,11);
export const minimumTodoBox={width:200,height:128};
export const initialTodoBox={width:320,height:220};
export const initialCalculatorBox=gridDimensions(30,16);
export const initialCardFontSizes={sticky:19,markdown:16,calculator:22,todo:14,tier:16} as const;
export const defaultStickyFill="#f9e7a6",defaultMarkdownFill="#fcfdff";
// A new text note starts one line tall. Changing paper later keeps the user's box.
const plainWidth=16*GRID_STEP,plainSize=initialCardFontSizes.sticky;
export const minimumStickyHeight=Math.ceil(2*cardPadding("sticky",plainWidth,plainSize)+plainSize*cardLineHeight);
export const initialPlainStickyBox=Object.freeze({width:plainWidth,height:gridCeiling(minimumStickyHeight)});
export function isPlainSticky(item:CardObject){
  return item.content.kind==="sticky"&&item.fill==="transparent"&&item.strokeWidth===0;
}
export function withCardPaper(item:CardObject,fill:string):CardObject{
  if(item.content.kind==="sticky"){
    if(fill==="transparent"&&!isPlainSticky(item))return {...item,fill,strokeWidth:0};
    if(fill!=="transparent"&&isPlainSticky(item))return {...item,fill,strokeWidth:1};
  }
  return item.fill===fill?item:{...item,fill};
}
export function fittedCard(item:CardObject):CardObject{
  if(item.content.kind==="todo")return item;
  const height=Math.max(item.height,isTierCard(item)?minimumTierHeight(item.width,item.content.ranking):cardLayout(item).height);return height===item.height?item:{...item,height};
}
export function changeJsonView(item:CardObject,bodyStart:number,action:JsonAction):CardObject|undefined{
  if(item.content.kind!=="markdown")return;
  const layout=cardLayout(item);
  const band=layout.bands.find(b=>b.kind==="code"&&b.bodyStart===bodyStart);
  if(band?.kind!=="code"||!band.json)return;
  const {json}=band;
  if(action===json.mode||action==="table"&&!json.table||
    typeof action==="object"&&!json.branches.some(b=>b.offset===action.toggle))return;
  const label=jsonViewSource(item.label,json.start,bodyStart,action);
  if(!label||label===item.label||label.length>MAX_CARD_TEXT)return;
  const next={...item,label};
  // Shrink auto-sized paper along with a folded tree. Respect manually enlarged paper.
  const height=cardLayout(next).height;
  const auto=item.height<=Math.max(initialDocumentBox.height,gridCeiling(layout.height));
  const h=auto?Math.max(initialDocumentBox.height,gridCeiling(height)):Math.max(item.height,height);
  if(h===item.height)return next;
  const dy=(h-item.height)/2;
  return {...next,height:h,at:{x:item.at.x-dy*Math.sin(item.rotation),y:item.at.y+dy*(Math.cos(item.rotation)-1)}};
}
// Only round a new frame. Reflow of an existing or explicitly sized card keeps its own bounds.
function fitNewCard(item:CardObject):CardObject{
  const fitted=fittedCard(item),height=gridCeiling(fitted.height);
  return height===fitted.height?fitted:{...fitted,height};
}
function cardDraft(kind:CardKind,at:Point,label:string,fill:string):CardObject{
  if(label.length>MAX_CARD_TEXT)throw new Error("内容超过 256 Ki 个字符");
  const note=kind==="sticky",plain=note&&fill==="transparent";
  return {id:allocateId(kind),kind:"shape",shape:"rect",at:gridPoint(at),...(plain?initialPlainStickyBox:note?initialStickyBox:kind==="calculator"?initialCalculatorBox:initialDocumentBox),rotation:0,
    cornerRadius:note?3:kind==="calculator"?7:5,fill,stroke:note?"#be9b50":"#b7c5d9",strokeWidth:plain?0:1,
    label,content:{kind,fontSize:initialCardFontSizes[kind]}};
}
export function newCard(kind:CardKind,at:Point,source="",fill=kind==="sticky"?defaultStickyFill:kind==="calculator"||kind==="todo"||kind==="tier"?"#ffffff":defaultMarkdownFill,width?:number):CardObject{
  const draft=cardDraft(kind,at,normalizeBreaks(source.replace(/^\uFEFF/,"")),fill);
  if(kind==="tier")return {...draft,...initialTierBox,width:width??initialTierBox.width,cornerRadius:14,stroke:"#d9dce2",
    label:draft.label||"从夯到拉",content:{...draft.content,ranking:tierPreset()}};
  if(kind==="todo")return {...draft,...initialTodoBox,width:width??initialTodoBox.width,cornerRadius:10,
    label:formatTodos(parseTodos(draft.label)),content:{...draft.content,title:cardName(kind)}};
  return width===undefined?fitNewCard(draft):fittedCard({...draft,width});
}
const maxFittedStickyWidth=29*GRID_STEP;
const pastedStickyMinimum=gridDimensions(8,5);
export function newPastedSticky(at:Point,source:string):CardObject{
  return newFittedSticky(at,source,{minimum:pastedStickyMinimum});
}
export function newFittedSticky(at:Point,source:string,options:{
  style?:Omit<CardStyle,"kind">;fill?:string;minimum?:Readonly<{width:number;height:number}>;
}={}):CardObject{
  const {style={fontSize:initialCardFontSizes.sticky},fill=defaultStickyFill,minimum={width:minimumCardWidth("sticky"),height:48}}=options;
  const item=cardDraft("sticky",at,normalizeBreaks(source),fill);
  const content:CardStyle={...style,kind:"sticky"};
  const {fontSize}=content, font=standaloneFont(fontSize,{...content,fontWeight:content.fontWeight??400});
  const measure=cardMeasure(topicMeasureContext(),font,fontSize);
  const padding=2*cardPadding("sticky",maxFittedStickyWidth,fontSize);
  let widest=0;
  for(const row of item.label.split("\n")){
    widest=Math.max(widest,measure(row));
    if(widest+padding>=maxFittedStickyWidth)break;
  }
  const width=Math.min(maxFittedStickyWidth,gridCeiling(Math.max(minimum.width,Math.ceil(widest+padding)+1)));
  return fitNewCard({...item,content,width,height:minimum.height});
}

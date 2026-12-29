import {blobBytes} from "./blob.ts";
import {textRows,normalizeBreaks,graphemePrefix} from "../features/text-layout.ts";
import type {PreviewFormat} from "../features/file-preview.ts";
import {inspectImage} from "../features/image-assets.ts";
import {decodeOutlineText,xmlChild,xmlChildren} from "./outline-xml.ts";
import {relatedPart,relationshipId,relationsPath,withOfficeParts,type OfficeParts} from "./office-parts.ts";
import {paragraphText,wordPart} from "./word-outline.ts";
import {drawOfficePage} from "../renderers/canvas2d/office-page.ts";
import type {PreviewSource} from "./preview-source.ts";

type OfficeFormat=Exclude<PreviewFormat,"pdf"|"ai"|"psd"|"mgcanvas">;
type Row={number:number;cells:string[]};
export type OfficePage=
  | {kind:"paper";lines:string[];headings?:ReadonlySet<string>}
  | {kind:"slide";lines:string[];picture?:Blob}
  | {kind:"grid";title:string;rows:Row[];start:number;columns:number};

const MAX_CELLS=100_000;
const MAX_PAGES=1000;
const elements=(root:Element,name:string)=>Array.from(root.getElementsByTagNameNS("*",name));
const text=(root:Element)=>elements(root,"t").map(t=>t.textContent).join("");

function paper(source:string,headings?:ReadonlySet<string>):OfficePage[]{
  if(!source.trim()||source.length>500_000)throw new Error();
  const pages:OfficePage[]=[];
  for(const section of source.split("\f")){
    const lines=textRows(section.replace(/\t/g,"    "),508,18,{wordWrap:true,maxLines:30_001});
    for(let i=0;i<lines.length;i+=30){
      if(pages.length>=MAX_PAGES)throw new Error();
      pages.push({kind:"paper",lines:lines.slice(i,i+30),headings});
    }
  }
  return pages;
}

/** Quoted separators, doubled quotes and embedded line breaks are data, never executable formulas. */
export function delimitedRows(source:string,separator:string){
  const rows:Row[]=[];
  let cells:string[]=[],value="",quoted=false,count=0;
  const push=()=>{
    if(++count>MAX_CELLS)throw new Error();
    cells.push(value);value="";
  };
  const row=()=>{push();rows.push({number:rows.length+1,cells});cells=[];};
  const input=normalizeBreaks(source);
  for(let i=0;i<input.length;i++){
    const char=input[i];
    if(quoted&&char==='"'){
      if(input[i+1]==='"'){value+='"';i++;}else quoted=false;
    }else if(!quoted&&char==='"'&&!value)quoted=true;
    else if(!quoted&&char===separator)push();
    else if(!quoted&&char==="\n")row();
    else value+=char;
  }
  if(quoted)throw new Error();
  if(!input.endsWith("\n"))row();
  return rows;
}

function appendGrid(pages:OfficePage[],title:string,rows:Row[]){
  const columns=rows.reduce((n,row)=>Math.max(n,row.cells.length),1);
  for(let start=0;start<columns;start+=5){
    for(let i=0;i<rows.length;i+=12){
      if(pages.length>=MAX_PAGES)throw new Error();
      pages.push({kind:"grid",title,rows:rows.slice(i,i+12),start,columns:Math.min(5,columns-start)});
    }
  }
}
function columnIndex(ref:string|null){
  const letters=ref?.match(/^([A-Z]{1,3})\d+$/)?.[1];
  if(!letters)return;
  let n=0;
  for(const letter of letters)n=n*26+letter.charCodeAt(0)-64;
  return n-1;
}
async function workbook(parts:OfficeParts,main:string,root:Element,rels?:Element){
  const pages:OfficePage[]=[];
  const strings=await parts.read(relatedPart(rels,main,"sharedStrings")??"xl/sharedStrings.xml");
  const shared=xmlChildren(strings,"si").map(text);
  let cells=0;
  for(const sheet of xmlChildren(xmlChild(root,"sheets"),"sheet")){
    if(["hidden","veryHidden"].includes(sheet.getAttribute("state")??""))continue;
    const id=relationshipId(sheet),path=id&&relatedPart(rels,main,"worksheet",id);
    if(!path)continue;
    const data=xmlChild(await parts.read(path),"sheetData"),rows:Row[]=[];
    for(const row of xmlChildren(data,"row")){
      if(row.getAttribute("hidden")==="1")continue;
      const values:string[]=[];
      for(const cell of xmlChildren(row,"c")){
        if(++cells>MAX_CELLS)throw new Error();
        const value=xmlChild(cell,"v")?.textContent,kind=cell.getAttribute("t");
        const index=columnIndex(cell.getAttribute("r"))??values.length;
        if(index>=16384)throw new Error();
        if(kind==="inlineStr")values[index]=text(cell);
        else if(value==null)values[index]=xmlChild(cell,"f")?"="+xmlChild(cell,"f")!.textContent:"";
        else if(kind==="s")values[index]=shared[Number(value)]??"";
        else if(kind==="b")values[index]=value==="1"?"TRUE":"FALSE";
        else values[index]=value;
      }
      if(values.length)rows.push({number:Number(row.getAttribute("r"))||rows.length+1,cells:values});
    }
    appendGrid(pages,sheet.getAttribute("name")??"工作表",rows);
  }
  return pages;
}

async function firstPicture(parts:OfficeParts,path:string,slide:Element){
  const blip=elements(slide,"blip")[0],id=blip&&relationshipId(blip,"embed");
  if(!id)return;
  const image=relatedPart(await parts.read(relationsPath(path)),path,"image",id);
  const bytes=image&&await parts.bytes(image);
  if(!bytes)return;
  const {mime}=inspectImage(bytes);
  if(mime==="image/png"||mime==="image/jpeg")return new Blob([bytes],{type:mime});
}

async function slides(parts:OfficeParts,main:string,root:Element,rels?:Element){
  const pages:OfficePage[]=[];
  for(const row of xmlChildren(xmlChild(root,"sldIdLst"),"sldId")){
    if(pages.length>=MAX_PAGES)throw new Error();
    const id=relationshipId(row),path=id&&relatedPart(rels,main,"slide",id);
    if(!path)continue;
    const slide=await parts.read(path);
    if(!slide||slide.getAttribute("show")==="0")continue;
    const source=elements(slide,"p").map(text).filter(Boolean).join("\n");
    const picture=await firstPicture(parts,path,slide).catch(()=>undefined);
    const lines=source?textRows(graphemePrefix(source,4096),picture?340:730,22,{wordWrap:true,maxLines:12}):[];
    pages.push({kind:"slide",lines,picture});
  }
  return pages;
}

export async function officePages(format:OfficeFormat,bytes:Uint8Array,signal:AbortSignal):Promise<OfficePage[]>{
  if(format==="txt"||format==="csv"||format==="tsv"){
    if(bytes.length>4*1024*1024)throw new Error();
    let source:string;
    try{source=decodeOutlineText(bytes);}catch{source=new TextDecoder("gb18030",{fatal:true}).decode(bytes);}
    if(source.includes("\0"))throw new Error();
    if(format==="txt")return paper(source);
    const pages:OfficePage[]=[];
    appendGrid(pages,format.toUpperCase(),delimitedRows(source,format==="csv"?",":"\t"));
    return pages;
  }
  return withOfficeParts(new Blob([blobBytes(bytes)]),async parts=>{
    const main=relatedPart(await parts.read("_rels/.rels"),"","officeDocument")??
      {docx:"word/document.xml",xlsx:"xl/workbook.xml",pptx:"ppt/presentation.xml"}[format];
    const root=await parts.read(main);
    if(!root)throw new Error();
    if(format==="docx"){
      const body=xmlChild(wordPart(root,"document"),"body");
      if(!body)throw new Error();
      const headings=new Set<string>();
      const paragraphs=elements(body,"p").map(p=>{
        const props=xmlChild(p,"pPr"),style=xmlChild(props,"pStyle")?.getAttributeNS(p.namespaceURI,"val");
        const value=paragraphText(p,true);
        if(style&&/^(title|heading\s*[1-9]|标题\s*\d*)$/i.test(style))headings.add(value);
        return xmlChild(props,"pageBreakBefore")?"\f"+value:value;
      });
      return paper(paragraphs.join("\n"),headings);
    }
    const rels=await parts.read(relationsPath(main));
    return format==="xlsx"?workbook(parts,main,root,rels):slides(parts,main,root,rels);
  },signal,24*1024*1024);
}

export async function openOfficePreview(format:OfficeFormat,bytes:Uint8Array,signal:AbortSignal):Promise<PreviewSource>{
  const pages=await officePages(format,bytes,signal);
  signal.throwIfAborted();
  if(!pages.length)throw new Error();
  const aspect={paper:600/840,slide:800/450,grid:720/488}[pages[0].kind];
  const sheets:{name:string;page:number}[]=[];
  if(format==="xlsx")pages.forEach((page,index)=>{
    if(page.kind==="grid"&&page.title!==sheets.at(-1)?.name)sheets.push({name:page.title,page:index});
  });
  return {count:pages.length,aspect,sheets,render:(index,width)=>drawOfficePage(pages[index],width,aspect,signal,format,index)};
}

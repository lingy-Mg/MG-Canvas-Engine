import {MindMapOutline} from "../features/mindmap-outline.ts";
import {relatedPart,relationsPath,withOfficeParts} from "./office-parts.ts";
import {xmlChild,xmlChildren} from "./outline-xml.ts";

const WORD_NAMESPACES=new Set([
  "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
  "http://purl.oclc.org/ooxml/wordprocessingml/main",
]);

export function wordPart(root:Element|undefined,name:string){
  if(root&&(root.localName!==name||!WORD_NAMESPACES.has(root.namespaceURI??"")))throw new Error("Word 文件的结构无效。");
  return root;
}

const val=(element:Element|undefined,key="val")=>element?.getAttributeNS(element.namespaceURI,key)??undefined;
function levelOf(element:Element|undefined,max:number,key="val"){
  const value=val(element,key);
  if(value!==undefined&&/^\d+$/.test(value)&&Number(value)<=max)return Number(value);
}

type ParagraphStyle={id:string;name?:string;base?:string;props?:Element};
function paragraphStyles(root:Element|undefined){
  const styles=new Map<string,ParagraphStyle>();
  for(const element of xmlChildren(root,"style")){
    const id=val(element,"styleId");
    if(id&&val(element,"type")==="paragraph")styles.set(id,{id,name:val(xmlChild(element,"name")),
      base:val(xmlChild(element,"basedOn")),props:xmlChild(element,"pPr")});
  }
  return styles;
}

function styleChain(styles:ReadonlyMap<string,ParagraphStyle>,id:string|undefined){
  const chain:ParagraphStyle[]=[],seen=new Set<string>();
  while(id&&!seen.has(id)){
    const style:ParagraphStyle=styles.get(id)??{id};
    seen.add(id);chain.push(style);id=style.base;
  }
  return chain;
}

function numberingLevels(root:Element|undefined){
  const abstract=new Map<string,ReadonlyMap<string,number>>(),instances=new Map<string,ReadonlyMap<string,number>>();
  function styleLevels(elements:Element[],levels:Map<string,number>){
    for(const element of elements){
      const style=val(xmlChild(element,"pStyle")),level=levelOf(element,8,"ilvl");
      if(style&&level!==undefined)levels.set(style,level);
    }
  }
  for(const element of xmlChildren(root,"abstractNum")){
    const id=val(element,"abstractNumId");
    if(id===undefined)continue;
    const levels=new Map<string,number>();
    styleLevels(xmlChildren(element,"lvl"),levels);abstract.set(id,levels);
  }
  for(const element of xmlChildren(root,"num")){
    const id=val(element,"numId");
    if(id===undefined)continue;
    const levels=new Map(abstract.get(val(xmlChild(element,"abstractNumId"))??""));
    styleLevels(xmlChildren(element,"lvlOverride").flatMap(override=>xmlChildren(override,"lvl")),levels);
    instances.set(id,levels);
  }
  return instances;
}

function headingStyle(name:string){
  const style=name.trim();
  if(/^(title|标题|標題)$/i.test(style))return 0;
  const match=/^(?:heading|标题|標題)\s*([1-9])$/i.exec(style);
  if(match)return Number(match[1]);
}

const blockContainers=new Set(["sdt","sdtContent","customXml","ins","moveTo"]);
const runContainers=new Set([...blockContainers,"r","hyperlink","smartTag","fldSimple"]);
function* wordContents(root:Element,containers:ReadonlySet<string>){
  const pending=Array.from(root.children).reverse();
  while(pending.length){
    const element=pending.pop()!;
    if(element.namespaceURI!==root.namespaceURI)continue;
    if(containers.has(element.localName)){
      for(let child=element.lastElementChild;child;child=child.previousElementSibling)pending.push(child);
    }else yield element;
  }
}

export function paragraphText(paragraph:Element,preservePages=false){
  const runs:string[]=[];
  for(const element of wordContents(paragraph,runContainers)){
    if(element.localName==="t")runs.push(element.textContent??"");
    else if(element.localName==="br"||element.localName==="cr")runs.push(preservePages&&val(element,"type")==="page"?"\f":"\n");
    else if(element.localName==="tab")runs.push("\t");
    else if(element.localName==="noBreakHyphen")runs.push("\u2011");
  }
  const text=runs.join("");
  return preservePages?text:text.trim();
}

/** Consume paragraphs from the main story and the styles that give them structural meaning. */
function readWordOutline(body:Element,stylesRoot:Element|undefined,numberingRoot:Element|undefined){
  const styles=paragraphStyles(stylesRoot),numbering=numberingLevels(numberingRoot),outline=new MindMapOutline();
  const chains=new Map<string,ParagraphStyle[]>();
  for(const paragraph of wordContents(body,blockContainers)){
    if(paragraph.localName!=="p")continue;
    const text=paragraphText(paragraph);
    if(!text)continue;
    const props=xmlChild(paragraph,"pPr"),styleId=val(xmlChild(props,"pStyle"))??"";
    if(!chains.has(styleId))chains.set(styleId,styleChain(styles,styleId));
    const chain=chains.get(styleId)!;
    const inherited=chain.map(style=>style.props);
    const outlineLvl=[props,...inherited].map(p=>levelOf(xmlChild(p,"outlineLvl"),9)).find(n=>n!==undefined);
    const heading=outlineLvl===undefined?chain.map(style=>headingStyle(style.name??"")??headingStyle(style.id)).find(n=>n!==undefined):
      outlineLvl===9?undefined:outlineLvl+1;
    if(heading!==undefined){outline.heading(heading,text);continue;}

    const directNum=xmlChild(props,"numPr"),styleNums=inherited.map(p=>xmlChild(p,"numPr"));
    const numId=[directNum,...styleNums].map(num=>val(xmlChild(num,"numId"))).find(id=>id!==undefined);
    if(numId&&numId!=="0"){
      const levels=numbering.get(numId);
      const linkedLevel=chain.map(style=>levels?.get(style.id)).find(n=>n!==undefined);
      const fallbackLevel=styleNums.map(num=>levelOf(xmlChild(num,"ilvl"),8)).find(n=>n!==undefined);
      outline.listItem(levelOf(xmlChild(directNum,"ilvl"),8)??linkedLevel??fallbackLevel??0,text);
    }else outline.paragraph(text);
  }
  return outline.rows;
}

export async function wordOutline(file:Blob){
  return withOfficeParts(file,async ({read})=>{
    const rootRels=await read("_rels/.rels");
    const main=relatedPart(rootRels,"","officeDocument")??"word/document.xml";
    const body=xmlChild(wordPart(await read(main),"document"),"body");
    if(!body)throw new Error("Word 文件没有可读取的正文。");
    const folder=main.slice(0,main.lastIndexOf("/")+1);
    const mainRels=await read(relationsPath(main));
    const styles=wordPart(await read(relatedPart(mainRels,main,"styles")??folder+"styles.xml"),"styles");
    const numbering=wordPart(await read(relatedPart(mainRels,main,"numbering")??folder+"numbering.xml"),"numbering");
    return readWordOutline(body,styles,numbering);
  });
}

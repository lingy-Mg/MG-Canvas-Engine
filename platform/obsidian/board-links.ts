import type {BoardDocument,BoardObject} from "../../core/document.ts";

export type BoardReference = {id:string; target:string};
export type BoardMatch = {id:string; text:string};

/** Resolve explicit relative Markdown paths from the source file. Keep ordinary
 * links untouched for the host's short-name resolver and final validation. */
export function vaultRelativeTarget(value:string,source:string):string|undefined {
  if (typeof value!=="string" || value.length>2048) return;
  if (!/^\.\.?\//u.test(value)) return value;
  const path=value.split("#",1)[0], parts=source.split("/");
  parts.pop();
  const tail=path.split("/");
  while (tail[0]==="." || tail[0]==="..") {
    if (tail.shift()===".." && !parts.pop()) return;
  }
  if (!tail.length || tail.some(segment=>!segment || segment==="." || segment==="..")) return;
  return [...parts,...tail].join("/")+value.slice(path.length);
}

// Exclude fenced code, inline code, and Obsidian/HTML comments from link and
// tag recognition. Do not parse Markdown by inserting it into a document.
function* prose(text:string) {
  let fence:RegExp|undefined, comment="",next=0;
  for (const raw of text.split("\n")) {
    const at=next,line=raw.endsWith("\r")?raw.slice(0,-1):raw;
    next+=raw.length+1;
    if (fence) {
      if (fence.test(line)) fence=undefined;
      continue;
    }
    const opening=!comment && /^ {0,3}(`{3,}|~{3,})/u.exec(line);
    if (opening) {
      fence=new RegExp("^ {0,3}"+opening[1][0]+"{"+opening[1].length+",}\\s*$");
      continue;
    }
    let start=0;
    for (const match of line.matchAll(/(?<!\\)(?:%%|<!--|-->|\x60+[^\x60]*\x60+)/gu)) {
      const token=match[0];
      if (comment) {
        if (token!==comment) continue;
        comment="";
      } else {
        if (token==="-->") continue;
        if (match.index>start) yield {line:line.slice(start,match.index),at:at+start};
        if (token==="%%" || token==="<!--") comment=token==="%%"?"%%":"-->";
      }
      start=match.index+token.length;
    }
    if (!comment && start<line.length) yield {line:line.slice(start),at:at+start};
  }
}

const links=/(?<!\\)(?:\[\[([^\[\]|]+)(?:\|[^\[\]]*)?\]\]|\[[^\[\]]*\]\([ \t]*(?:<([^<>]+)>|((?:[^()\s<>]|\([^()]*\))+))(?:[ \t]+(?:"[^"]*"|'[^']*'))?[ \t]*\))/gu;

/** The editor follows the first local target in displayed order. Leave
 * headings and block IDs intact, and skip remote, malformed and escaped links. */
export function* wikiLinks(text?:string,offset?:number) {
  if (!text?.includes("[")) return;
  for (const {line,at} of prose(text)) for (const match of line.matchAll(links)) {
    if(offset!==undefined&&(offset<at+match.index||offset>at+match.index+match[0].length))continue;
    let link=match[1]?.replace(/\\$/u,"");
    if (link===undefined) {
      try { link=decodeURIComponent(match[2]??match[3]); }
      catch { continue; }
    }
    link=link.trim();
    if (link && link.length<=2048 && !/^[#\/]|[\x00-\x1f\x7f<>:\[\]\\|]/u.test(link)) yield link;
  }
}

function* fields(item:BoardObject): Generator<string|undefined> {
  switch (item.kind) {
    case "shape": {
      yield item.label; yield item.note; yield item.content?.title;
      const ranking=item.content?.ranking;
      if (ranking) {
        for (const tier of ranking.tiers) {
          yield tier.name;
          for (const entry of tier.items) yield entry.text;
        }
        for (const entry of ranking.pool) yield entry.text;
      }
      break;
    }
    case "connector": yield item.label; yield item.note; break;
    case "text": yield item.text; break;
    case "section": yield item.title; yield item.description; break;
    case "mindmap":
      for (const topic of Object.values(item.topics)) {
        yield topic.text; yield topic.note; yield topic.task?.owner??topic.work?.owner;
      }
      for (const summary of item.summaries??[]) yield summary.text;
      break;
    case "table":
      for (const row of item.cells) for (const cell of row) yield cell.text;
      break;
    case "calendar":
      yield* Object.values(item.entries);
      yield* Object.values(item.holidays??{});
      break;
    case "gantt":
      yield item.title;
      for (const task of item.tasks) { yield task.text; yield task.owner; }
      break;
    case "timer": yield item.title; break;
    case "attachment": yield item.name; break;
  }
  for (const task of item.taskLinks??[]) { yield task.text; yield task.owner; }
}

/** Only user-facing text and annotations participate. Never descend into
 * scripts, runtime state, unplaced component definitions or asset bytes. */
export function* boardText(doc:BoardDocument):Generator<BoardMatch> {
  for (const item of Object.values(doc.objects)) {
    for (const text of fields(item)) if (text) yield {id:item.id,text};
  }
}

export function boardReferences(doc:BoardDocument):BoardReference[] {
  const result:BoardReference[]=[], seen=new Set<string>();
  let previous:string|undefined;
  for (const {id,text} of boardText(doc)) {
    if (!text.includes("[")) continue;
    if (previous!==id) { previous=id; seen.clear(); }
    for (const target of wikiLinks(text)) if (!seen.has(target)) {
      seen.add(target);
      result.push({id,target});
    }
  }
  return result;
}

export function boardLinks(doc:BoardDocument):string[] {
  return [...new Set(boardReferences(doc).map(ref=>ref.target))];
}

const normalize=(s:string)=>s.normalize("NFC").toLowerCase();
const tags=/(?<![\p{L}\p{N}\p{M}#_\/\\])#([\p{L}\p{N}\p{M}\p{So}\u200d_/-]+)/gu;
export function* boardTags(text:string):Generator<string> {
  if (!text.includes("#")) return;
  for (const {line} of prose(text)) {
    for (const [,name] of line.replace(links," ").matchAll(tags)) {
      if (!/^\p{N}+$/u.test(name)) yield name;
    }
  }
}
function hasTags(text:string,wanted:string[]) {
  const missing=new Set(wanted);
  for (const name of boardTags(text)) {
    for (const tag of missing) if (name===tag || name.startsWith(tag+"/")) missing.delete(tag);
    if (!missing.size) return true;
  }
  return false;
}

function termsFor(query:string) {
  return normalize(query.trim()).split(/\s+/u).filter(Boolean).map(term=>{
    const tag=/^(?:tag:#?|#)(.+)$/u.exec(term)?.[1];
    return {literal:tag?"#"+tag:term,tag};
  });
}

/** A new search can reuse negative results only if it implies every previous
 * term. #plan/a implies #plan, but #planning does not. */
export function refinesBoardSearch(previous:string,query:string) {
  const next=termsFor(query);
  return termsFor(previous).every(old=>next.some(term=>old.tag
    ? term.tag===old.tag || term.tag?.startsWith(old.tag+"/")
    : term.literal.includes(old.literal)));
}

/** Runs inside the converter worker. Only a short excerpt per matched object
 * crosses the channel, and no query, tag list or excerpt enters the cache. */
export function searchBoardText(doc:BoardDocument,query:string):BoardMatch[] {
  const terms=termsFor(query);
  if (!terms.length) return [];
  const wanted=terms.flatMap(term=>term.tag??[]);
  const result:BoardMatch[]=[];
  for (const {id,text:raw} of boardText(doc)) {
    if (result.at(-1)?.id===id || wanted.length && !raw.includes("#")) continue;
    // Normalize before taking the excerpt so that a long run of decomposed
    // characters before a match does not shift it out of the displayed text.
    const text=raw.normalize("NFC"), source=text.toLowerCase();
    const at=source.indexOf(terms[0].literal);
    if (at<0 || !terms.every(({literal},i)=>i===0 || source.includes(literal))) continue;
    // Only parse Markdown if all terms occur literally in this field.
    if (wanted.length && !hasTags(source,wanted)) continue;
    let offset=at;
    if (text.length!==source.length) {
      offset=0;
      let lower=0;
      for (const char of text) {
        if (lower>=at) break;
        lower+=char.toLowerCase().length;
        offset+=char.length;
      }
    }
    let from=Math.max(0,offset-32), end=offset+88;
    if (/[\uDC00-\uDFFF]/u.test(text[from])) from--;
    if (/[\uDC00-\uDFFF]/u.test(text[end])) end++;
    result.push({id,text:(from?"…":"")+text.slice(from,end).replace(/\s+/gu," ")+(text.length>end?"…":"")});
    if (result.length===100) break;
  }
  return result;
}

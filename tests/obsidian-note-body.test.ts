import assert from "node:assert/strict";
import {test} from "node:test";
import type {App,CachedMetadata,EmbedCache,TFile,resolveSubpath} from "obsidian";
import {bodyTargetLimit,bodyTargets,readNoteBody,type BodyTarget} from "../obsidian-plugin/src/note-body.ts";

const position=(start:number,end:number)=>({start:{offset:start},end:{offset:end}});
function library(){
  const files=new Map<string,TFile>(),reads:TFile[]=[];
  const notes=new Map<TFile,{cache:CachedMetadata;source:string}>();
  const ranges=new Map<CachedMetadata,Map<string,unknown>>();
  const resolve=((cache:CachedMetadata,key:string)=>ranges.get(cache)?.get(key)??null) as typeof resolveSubpath;
  const vault={
    getFileByPath:(path:string)=>files.get(path)??null,
    async cachedRead(file:TFile){reads.push(file);return notes.get(file)!.source;},
  };
  const app={vault,metadataCache:{
    getFileCache:(file:TFile)=>notes.get(file)?.cache??null,
    getFirstLinkpathDest:(path:string,origin:string)=>{
      assert(files.has(origin));
      return files.get(path)??files.get(path+".md")??null;
    },
  }} as unknown as App;
  function add(path:string,source:string){
    const file={path,extension:path.split(".").at(-1),stat:{size:Buffer.byteLength(source),mtime:10}} as TFile;
    const cache:CachedMetadata={embeds:[]};
    files.set(path,file);
    notes.set(file,{source,cache});
    const parts=new Map<string,unknown>();
    ranges.set(cache,parts);
    function section(subpath:string,start:number,end:number|null){
      const id=subpath.slice(2);
      const range=subpath.startsWith("#^")?{type:"block",block:{id}}:{type:"heading",current:{heading:subpath.slice(1)}};
      parts.set(subpath,{...range,start:{offset:start},end:end===null?null:{offset:end}});
    }
    function embed(link:string,original="![["+link+"]]",start=source.indexOf(original)){
      assert(start>=0);
      const row={link,original,position:position(start,start+original.length)} as EmbedCache;
      cache.embeds!.push(row);
      return row;
    }
    return {file,source,cache,embed,section,
      targets:(subpath="")=>bodyTargets(app,file,subpath,resolve),
      read:(allowed:BodyTarget[]=[],subpath="")=>readNoteBody(app,file,subpath,allowed,resolve),
    };
  }
  return {app,resolve,add,reads,notes,vault};
}

test("a confirmed shelf block projects as a quote without frontmatter, its anchor or later inventory",async()=>{
  const {add,reads}=library();
  const link="图个明白体验/04 余书去向#^shelf";
  const source="\uFEFF---\r\n负责人: 周禾\r\n---\r\n# 换书规则 📘\r\n\r\n- [x] 分好书\r\n> [!example] 今日推荐\r\n\r\n![["+link+"]]\r\n\r\n[[另一篇|原文]]";
  const rules=add("图个明白体验/03 换书规则.md",source);
  rules.embed(link);
  const sentence="**16:30**  余书装进蓝色周转箱，送到社区阅览室二楼。";
  const shelf=add("图个明白体验/04 余书去向.md","---\n人: 陈木\n---\n# 交接\n\n"+sentence+" ^shelf\n\n## 交给谁\n\n清点表");
  shelf.section("#^shelf",shelf.source.indexOf(sentence),shelf.source.indexOf("\n\n##"));
  const allowed=rules.targets();
  assert.deepEqual(allowed,[{file:shelf.file,subpath:"#^shelf"}]);
  assert.deepEqual(reads,[]);
  assert((await rules.read()).includes("![["+link+"]]"));
  assert.deepEqual(reads,[rules.file]);
  assert.equal(await rules.read(allowed),"# 换书规则 📘\n\n- [x] 分好书\n> [!example] 今日推荐\n\n> "+sentence+"\n\n[[另一篇|原文]]");
  assert.deepEqual(reads,[rules.file,rules.file,shelf.file]);
  shelf.section("#^shelf",shelf.source.indexOf(sentence),shelf.source.indexOf(" ^shelf"));
  assert.equal(await shelf.read([],"#^shelf"),sentence);
});

test("only direct embeds inside the selected heading are read, including encoded Markdown and repeated aliases",async()=>{
  const {add,reads}=library();
  const child=add("A B.md","# Public\n**Hello**\n![[Private]]\n## Sub\n- [ ] Task\n# Other\nSECRET");
  child.section("#Public",0,child.source.indexOf("# Other"));
  child.embed("Private");
  const other=add("Private.md","forbidden");
  const note=add("Note.md","![[Private]]\n\n# First\n![[A B#Public|alias]]\n![note](A%20B.md#Public)\n# Second\n![[A B]]");
  note.embed("A B");
  note.embed("A B.md#Public","![note](A%20B.md#Public)");
  note.embed("A B#Public","![[A B#Public|alias]]");
  note.embed("Private");
  note.section("#First",note.source.indexOf("# First"),note.source.indexOf("# Second"));
  const grants=note.targets("#First");
  assert.deepEqual(grants,[{file:child.file,subpath:"#Public"}]);
  const quote="> # Public\n> **Hello**\n> ![[Private]]\n> ## Sub\n> - [ ] Task";
  assert.equal(await note.read([...grants,{file:other.file,subpath:""}],"#First"),"# First\n"+quote+"\n"+quote);
  assert.deepEqual(reads,[note.file,child.file]);
  assert.equal(await note.read([{file:child.file,subpath:""}],"#First"),"# First\n![[A B#Public|alias]]\n![note](A%20B.md#Public)");
  assert.deepEqual(reads,[note.file,child.file,note.file]);
});

test("code, escapes and comments cannot trigger reads even with misleading cached embed positions",async()=>{
  const {add,reads}=library();
  const child=add("Secret.md","forbidden");
  const lines=["---","alias: ![[Secret]]","---","# 公告","a%%hidden%%b <!-- inline -->c",
    "%% comment","![[Secret]]","%%","<!-- ![[Secret]] -->",
    "Inline `%% not a comment %% ![[Secret]]`","\\![[Secret]]","",
    "> ~~~"," > <!-- ![[Secret]] -->","> ~~~","","    %% ![[Secret]] %%","","```ts","![[Secret]]","```"];
  const note=add("Note.md",lines.join("\n"));
  for(const match of note.source.matchAll(/!\[\[Secret\]\]/g))note.embed("Secret",match[0],match.index);
  const body=await note.read([{file:child.file,subpath:""}]);
  assert(body.startsWith("# 公告\nab c"));
  assert(!/hidden|alias:|inline|%% comment/.test(body));
  assert(body.includes("Inline `%% not a comment %% ![[Secret]]`"));
  assert(body.includes(" > <!-- ![[Secret]] -->"));
  assert(body.includes("    %% ![[Secret]] %%"));
  assert(body.endsWith("```ts\n![[Secret]]\n```"));
  assert.deepEqual(reads,[note.file]);
});

test("new targets, replacements at a previously approved path, stale metadata and uncached syntax stay literal",async()=>{
  const {add,reads}=library();
  const note=add("A.md","![[A]] ![[B]] ![[C]] ![[D]] ![[photo.png]] ![x](https://example.org/x) ![[E]]");
  add("B.md","approved");
  const c=add("C.md","private");
  const d=add("D.md","private");
  const e=add("E.md","private");
  add("photo.png","attachment");
  note.embed("A");note.embed("B");note.embed("photo.png");note.embed("https://example.org/x","![x](https://example.org/x)");
  const grants=note.targets();
  assert.equal(grants.length,1);
  add("B.md","replacement");
  note.embed("C","![[D]]");
  note.embed("D","![[D]]",note.source.indexOf("![[D]]")+1);
  assert.equal(await note.read([...grants,...[c,d,e].map(row=>({file:row.file,subpath:""}))]),note.source);
  assert.deepEqual(reads,[note.file]);
});

test("a synchronous batch shares reads across 128 cards, never the approved scope or a previous batch",async()=>{
  const {add,reads,notes}=library();
  const main=add("Main.md","![[Sub]]");
  main.embed("Sub");
  const sub=add("Sub.md","first");
  const grants=main.targets();
  const bodies=await Promise.all(Array.from({length:128},(_,i)=>main.read(i%2?grants:[])));
  assert.deepEqual(reads,[main.file,sub.file]);
  bodies.forEach((body,i)=>assert.equal(body,i%2?"> first":"![[Sub]]"));
  notes.get(sub.file)!.source="later";
  assert.equal(await main.read(grants),"> later");
  assert.deepEqual(reads,[main.file,sub.file,main.file,sub.file]);
});

test("a stale heading or block range cannot import adjacent sections or paragraphs",async()=>{
  const {add}=library();
  const note=add("Note.md","# Public\nOK\n# Secret\nhidden\n\nOther\n\nOK ^id");
  note.section("#Public",0,null);
  note.section("#^id",note.source.indexOf("Other"),null);
  await assert.rejects(note.read([],"#Public"),/索引/);
  await assert.rejects(note.read([],"#^id"),/索引/);
  note.section("#Public",note.source.indexOf("# Secret"),null);
  note.section("#^id",note.source.indexOf("OK ^id"),note.source.length+1);
  await assert.rejects(note.read([],"#Public"),/索引/);
  await assert.rejects(note.read([],"#^id"),/索引/);
  await assert.rejects(note.read([],"#Missing"),/未找到/);
});

test("a matching child heading under a different parent does not satisfy a nested heading link",async()=>{
  const {add,resolve,app}=library();
  const note=add("Note.md","# Actual\n## Slot\nxxx");
  note.section("#Slot",note.source.indexOf("## Slot"),null);
  const value=resolve(note.cache,"#Slot");
  assert.equal(await readNoteBody(app,note.file,"#Actual#Slot",[],()=>value),"## Slot\nxxx");
  await assert.rejects(readNoteBody(app,note.file,"#Wrong#Slot",[],()=>value),/索引/);
});

test("snapshot, identity and index changes during child reads abort without returning a partial body",async()=>{
  const {app,vault,resolve,add}=library();
  const parent=add("Main.md","![[Child]]");
  parent.embed("Child");
  const child=add("Child.md","Hello");
  const grants=parent.targets();
  await assert.rejects(readNoteBody(app,parent.file,"",grants,resolve,{cache:parent.cache,source:"previous"}),/索引/);
  await assert.rejects(readNoteBody(app,parent.file,"",grants,resolve,{cache:{},source:parent.source}),/索引/);
  const read=vault.cachedRead;
  vault.cachedRead=async file=>{
    if(file===child.file)add("Main.md","replacement");
    return read(file);
  };
  await assert.rejects(parent.read(grants),/索引/);
  await assert.rejects(parent.read(grants),/确认/);
});

test("index pages, empty notes, excessive input, expanded output and excessive grants fail closed",async()=>{
  const {add,reads}=library();
  const note=add("Note.md","![[Other]]\n![[Other]]");
  note.embed("Other");
  note.embed("Other","![[Other]]",note.source.lastIndexOf("![[Other]]"));
  add("Other.md","---\nkind: generated\nmgcanvas-index: true\n---\nforbidden");
  await assert.rejects(note.read(note.targets()),/索引笔记/);
  await assert.rejects(add("Empty.md","%% hidden %%").read(),/正文/);
  const big=add("Other.md","字".repeat(180000));
  await assert.rejects(note.read(note.targets()),/512 KiB/);
  assert(!reads.includes(big.file));
  add("Other.md","字".repeat(95000));
  await assert.rejects(note.read(note.targets()),/过长/);
  const grants=Array(bodyTargetLimit+1).fill(note.targets()[0]);
  await assert.rejects(note.read(grants),/确认/);
});

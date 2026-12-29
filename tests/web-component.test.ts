import {test} from "node:test";
import assert from "node:assert/strict";
import {demo} from "../app/demo.ts";
import {droppedWebData,transferredFiles,webFiles,webFromDrop} from "../app/web-files.ts";
import {assertDocument,objectAssetIds} from "../core/document.ts";
import {validWebSource,webPath} from "../core/web.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {deleteBoardSelection} from "../features/flow.ts";
import {AssetVault} from "../features/image-assets.ts";
import {portableComponent,stageComponent} from "../features/portable-component.ts";
import {commitWeb,defaultEntry,isWeb,mergeWebFiles,readWeb,webLink,type WebDraft} from "../features/web-component.ts";
import {encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import {moduleSource,projectPath,projectURL} from "../platform/web-site.ts";
import {EditorSession} from "../session/editor.ts";
import {webCovered} from "../app/web-layer.ts";
import type {DrawGroup} from "../scene/board.ts";

test("cached Web views use the same paint order, viewport padding and forced inclusions as normal painting",()=>{
  const rect=(x:number,w:number)=>({min:{x,y:0},max:{x:x+w,y:200}});
  const group=(id:string,x:number,w:number):DrawGroup=>({id,bounds:rect(x,w),picks:[],items:[]});
  const layer=[group("behind",25,100),group("web",0,800),group("touching",800,100),group("cover",730,40)];
  assert.equal(webCovered(layer,1),true);
  assert.equal(webCovered(layer,1,rect(-32,700)),false);
  assert.equal(webCovered(layer,1,rect(-32,700),["cover"]),true);
  assert.equal(webCovered(layer,1,rect(730,20)),true);
  assert.equal(webCovered(layer.slice(0,3),1),false);
  assert.equal(webCovered(layer,3),false);
});

const at={x:0,y:0},camera={offset:at,zoom:1};
const file=(path:string,text:string)=>({path,bytes:new TextEncoder().encode(text)});
const files=[file("a/index.html",'<a href="../b/">B</a>'),file("b/index.html","hello"),
  file("a/图片 #1.svg","<svg/>"),file("b/icon.svg","<svg/>")];
function setup(){
  const editor=new EditorSession(demo,camera),vault=new AssetVault();
  const put=(draft:WebDraft,target:Parameters<typeof commitWeb>[3]=at)=>commitWeb(editor,vault,draft,target,editor.generation);
  return {editor,vault,put};
}
test("web links and paths exclude local files, credentials and ambiguous manifests",()=>{
  for(const raw of ["javascript:alert(1)","data:text/html,x","file:///a","https://u:p@site.com","http://","https://a\\b","http://ipc.localhost/"])
    assert.equal(webLink(raw),undefined,raw);
  assert.equal(webLink(" https://example.com/p?q=a#section "),"https://example.com/p?q=a#section");
  for(const path of ["/index.html","a/../b","./a","a\\b","a//b","d:/test","x\0"])assert(!webPath(path));
  for(const path of ["图片 #1.svg","a/问号?","guide/index.html","toString","__proto__","a/100%"])assert.equal(projectPath(projectURL(path)),path);
  assert.equal(projectPath(new URL("../../b/?q=1#x",projectURL("a/sub/file.html")).href),"b/index.html");
  assert.equal(projectPath("https://example.org/"),undefined);
  assert.equal(defaultEntry(files),"");
  assert.equal(defaultEntry(files,"b/index.html"),"b/index.html");
  assert.equal(defaultEntry([...files,{path:"index.html"}]),"index.html");
  const row={path:"home.htm",assetId:"file"};
  const valid=(rows:unknown[],entry="home.htm",id="file")=>validWebSource({kind:"project",entry,files:rows},id,asset=>asset==="file");
  assert(valid([row]));
  assert(!valid([row,row]));
  assert(!valid([row],"other.htm"));
  assert(!valid([row],row.path,"wrong"));
  assert(!valid([{...row,assetId:"missing"}]));
  assert(!valid([{...row,path:"../home.htm"}]));
  assert(!valid([{...row,path:"x.png"}],"x.png"));
});

test("file transfers capture item-only clipboard files without treating text links as pasted sites",async()=>{
  const html=new File(["<h1>原文</h1>"],"资料.HTML",{type:"text/html"});
  const items=[{kind:"file",getAsFile:()=>html}];
  const data={files:[],items,getData:()=>"https://example.org/"} as unknown as DataTransfer;
  const pasted=transferredFiles(data);
  items.length=0;
  assert.deepEqual(await webFromDrop(pasted),{kind:"html",path:html.name,value:await html.text()});
  assert.equal(await webFromDrop(transferredFiles(data)),undefined);
  assert.deepEqual(await webFromDrop(droppedWebData(data)),{kind:"url",value:"https://example.org/"});
});

test("directory drops drain all batches and preserve relative roots when adding folders",async()=>{
  const leaf=(name:string)=>({isFile:true,name,file:(ok:(f:File)=>void)=>ok(new File([name],name))});
  function dir(name:string,...children:unknown[]){
    return {isDirectory:true,name,createReader(){
      let i=0;
      return {readEntries:(ok:(entries:unknown[])=>void)=>ok(children.slice(i,++i))};
    }} as unknown as FileSystemDirectoryEntry;
  }
  const guide=dir("guide",leaf("index.html"),dir("img",leaf("灯塔.svg")),dir(".git",leaf("config")));
  const museum=dir("museum",leaf("index.html"));
  const drop={files:[],roots:[dir("root",guide,museum,leaf("index.html"))]};
  const site=await webFromDrop(drop);
  assert(site?.kind==="project");
  assert.equal(site.entry,"index.html");
  assert.deepEqual(site.files.map(f=>f.path),["guide/index.html","guide/img/灯塔.svg","museum/index.html","index.html"]);
  assert.deepEqual(await webFiles({files:[],roots:[guide]},true),site.files.slice(0,2));
  assert.deepEqual(await webFiles({files:[],roots:[guide,museum]}),site.files.slice(0,3));
  const notes=await webFromDrop({files:[],roots:[dir("notes",leaf("README.md"))]});
  assert(notes?.kind==="files");
  assert.equal(notes.entries[0].path,"notes/README.md");
  assert.equal((await webFromDrop({files:[new File(["page"],"Page.HTM")],roots:[]}))?.kind,"html");
  assert.deepEqual(await webFromDrop({files:[],roots:[],link:"https://example.org/"}),{kind:"url",value:"https://example.org/"});
});

test("single-file source changes keep the filename, undo once and reopen with the edited bytes",async()=>{
  const {editor,vault,put}=setup();
  const first={kind:"html",path:"导览.htm",value:"<h1>入口</h1>\r\n<!--原稿-->"} as const;
  const page=put(first),doc=editor.doc;
  assert.equal(put(first,page),page);
  assert.equal(editor.doc,doc);
  assert.throws(()=>put({...first,value:"  "},page),/HTML/);
  assert.equal(editor.doc,doc);
  const draft={...first,value:"<h1>更新</h1>\n<!--"+"x".repeat(65536)+"-->"};
  const next=put(draft,page);
  assert.equal(next.id,page.id);
  assert.deepEqual(next.web,{kind:"html",path:first.path});
  assert.deepEqual(readWeb(next,vault),draft);
  assert.throws(()=>put(first,page),/画板或组件已变化/);
  editor.undo();
  assert.deepEqual(editor.doc.objects[page.id],page);
  assert.deepEqual(readWeb(page,vault),first);
  editor.redo();
  const reopened=await readProjectInput(await encodeProjectArchive(editor.doc,vault));
  assert.deepEqual(reopened.document.objects[next.id],next);
  assert.deepEqual(reopened.assets[0].bytes,new TextEncoder().encode(draft.value));
});

test("file list edits replace only exact paths, undo deletion and reject stale writes",()=>{
  const {editor,vault,put}=setup();
  const empty=put({kind:"empty"});
  const url=put({kind:"url",value:"https://example.org"},empty);
  assert.deepEqual(readWeb(url,vault),{kind:"url",value:"https://example.org/"});
  const html=put({kind:"html",value:"<h1>官网</h1>"},url);
  assert.equal(readWeb(html,vault).kind,"html");
  const first=put({kind:"project",entry:"b/index.html",files},html);
  assert(first.web.kind==="project");
  assert.equal(Object.keys(editor.doc.assets).length,3);
  const before=first.web.files;
  assert.throws(()=>put({kind:"project",entry:"",files:[{path:"broken.css",assetId:"missing"}]},first),/缺少网页资源/);
  const merged=mergeWebFiles(before,[file("b/index.html","new"),file("ext.js","")]);
  assert.deepEqual(merged.conflicts,["b/index.html"]);
  assert.equal(merged.files[0],before[0]);
  assert.throws(()=>mergeWebFiles(before,[files[0],files[0]]));
  const updated=put({kind:"project",entry:"b/index.html",files:merged.files},first);
  assert.notEqual(updated.assetId,first.assetId);
  assert(!editor.doc.assets[first.assetId]);
  assert(updated.web.kind==="project");
  const removed=put({kind:"project",entry:"",files:updated.web.files.filter(f=>f.path!=="b/index.html")},updated);
  assert(!editor.doc.assets[updated.assetId]);
  assert.throws(()=>put({kind:"empty"},updated));
  const prior=vault.assetIds().length;
  assert.throws(()=>put({kind:"project",entry:"lost.html",files:[file("temp.txt","temp")]},removed));
  assert.equal(vault.assetIds().length,prior);
  editor.undo();assert.deepEqual(editor.doc.objects[updated.id],updated);
  editor.redo();assert.deepEqual(editor.doc.objects[removed.id],removed);
  const last=put({kind:"project",entry:"",files:[]},editor.doc.objects[removed.id] as typeof removed);
  assertDocument(editor.doc);assert.equal(objectAssetIds(last).length,1);
  assert(deleteBoardSelection(editor));assert.equal(Object.keys(editor.doc.assets).length,0);
});

test("ZIP, JSON, clipboard and global components remap all site files without executing code",async()=>{
  const {editor,vault,put}=setup();
  const original=put({kind:"project",entry:"a/index.html",files});
  for(const input of [await encodeProjectArchive(editor.doc,vault),encodeProject(editor.doc,vault)]){
    const copy=await readProjectInput(input);
    assert.deepEqual(copy.document.objects[original.id],original);
    assert.equal(copy.assets.length,3);
  }
  const clip=decodeClipboard(encodeClipboard(captureClipboard(editor.doc,[original.id],vault)!))!;
  const target=setup();
  assert(pasteClipboard(target.editor,target.vault,clip));
  const pasted=target.editor.doc.objects[target.editor.selection!];
  assert(isWeb(pasted)&&pasted.web.kind==="project");
  for(const [i,f] of pasted.web.files.entries()){
    assert.equal(f.path,files[i].path);
    assert.deepEqual(target.vault.get(f.assetId)?.bytes,files[i].bytes);
  }
  const portable=portableComponent(editor.doc,{kind:"fragment",owner:original.id,members:clip.document},vault);
  assert(stageComponent(target.editor.doc,"Site",portable,target.vault,def=>{
    const value=def.members.objects[original.id];
    assert(isWeb(value)&&value.web.kind==="project");
    assert.deepEqual(value.web,pasted.web);
    return true;
  },()=>target.editor.doc));
  const second=target.put({kind:"project",entry:"b/index.html",files});
  assert(deleteBoardSelection(target.editor));
  assert(!target.editor.doc.objects[second.id]);
  assertDocument(target.editor.doc);
  assert.equal(Object.keys(target.editor.doc.assets).length,3);
});

test("module specifiers use their own directory, leaving strings and comments alone",()=>{
  const code=moduleSource('import "./start.js"; export * from "../end.js"; import("./data.js"); const u=import.meta.url; // import("keep")',projectURL("src/index.js"));
  for(const name of ["src/start.js","end.js","src/data.js","src/index.js"])assert(code.includes(projectURL(name)));
  assert(code.endsWith('// import("keep")'));
});

test("location reads and navigation use the page address without modifying local variables",()=>{
  const translate=(code:string)=>moduleSource(code,projectURL("src/app.js"));
  assert.equal(translate("location.href = './detail.html'"),"globalThis.__mgWebLocation.href = './detail.html'");
  assert.equal(translate("window.location.search+document.location.hash"),
    "globalThis.__mgWebLocation.search+globalThis.__mgWebLocation.hash");
  for(const code of ["function read(location){return location.href}","const record={location:42}; record.location",
    "const doc='location.href'","// location.hash"])assert.equal(translate(code),code);
});

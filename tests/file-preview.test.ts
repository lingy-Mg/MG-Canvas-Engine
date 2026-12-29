import assert from "node:assert/strict";
import {test} from "node:test";
import {demo} from "../app/demo.ts";
import {FilePreviews} from "../app/file-previews.ts";
import {openProjectPreview,readPreviewBoard} from "../app/project-preview.ts";
import {ShareFileScroll} from "../app/share-file-scroll.ts";
import {EditInbox,ShareStream} from "../platform/share-stream.ts";
import {commitCanvasFiles} from "../features/attachments.ts";
import {fileFrame,filePreview,pageControls,pageLayout,pagePosition,previewFormat,PREVIEW_MIN,projectPreviewButton} from "../features/file-preview.ts";
import {AssetVault} from "../features/image-assets.ts";
import {delimitedRows,officePages} from "../platform/office-preview.ts";
import {previewScale} from "../platform/preview-source.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import {attachmentDownloadBox,buildScene,hitTest} from "../scene/board.ts";
import {EditorSession} from "../session/editor.ts";
import {resizable,resizeObject,rotatable} from "../session/resize.ts";

const encode=(text:string)=>new TextEncoder().encode(text);
const camera={offset:{x:0,y:0},zoom:1};
const viewport={min:{x:0,y:0},max:{x:1200,y:900}};

test("file frames keep original bytes and stack as one undoable import, including unknown files",async()=>{
  const editor=new EditorSession(demo,camera),vault=new AssetVault();
  const names=["项目.PdF","设计.PSD","插画.ai","总结.docx","排期.xlsx","汇报.pptx","汇总.csv","预算.tsv","备注.txt","旧版.doc","other.bin"];
  const files=names.map((name,i)=>({name,bytes:encode("original "+i)}));
  assert(commitCanvasFiles(editor,vault,files,{x:20,y:10},editor.generation));
  const {doc,selectedIds}=editor;
  let y=10;
  for(const [i,id] of selectedIds.entries()){
    const item=doc.objects[id];assert(item.kind==="attachment"&&item.assetId);
    assert.equal(item.name,names[i]);assert.equal(item.at.y,y);
    assert.equal(item.width%22,0);assert.equal(item.height%22,0);
    assert.equal(item.height>66,i<9);
    assert.equal(Boolean(filePreview(item)),i<9);
    assert.equal(resizable(item),i<9);
    assert.deepEqual(vault.get(item.assetId)?.bytes,files[i].bytes);
    const [group]=buildScene(doc,undefined,[id]);
    assert.deepEqual(group.filePreview,filePreview(item)?.box);
    const arrow=attachmentDownloadBox(item);
    assert.equal(arrow.at.y+arrow.height/2,y+(i<9?27:33));
    assert.equal(hitTest([group],{x:50,y:y+item.height-8},0),id);
    y+=item.height+12;
  }
  assert.equal(selectedIds.length,names.length);
  editor.undo();assert.deepEqual(editor.doc,demo);editor.redo();assert.deepEqual(editor.doc,doc);
  const reopened=await readProjectInput(await encodeProjectArchive(editor.doc,vault));
  assert.deepEqual(reopened.assets.map(asset=>asset.bytes),files.map(file=>file.bytes));
  assert.deepEqual(reopened.document,JSON.parse(JSON.stringify(doc)));
});

test("file cards keep a distinct format line and fit long titles before their controls",()=>{
  const editor=new EditorSession(demo,camera),vault=new AssetVault();
  const formats=["mgcanvas","pdf","ai","psd","docx","xlsx","pptx","csv","tsv","txt","zip"];
  const files=formats.map(ext=>({name:"项目设计与交付记录".repeat(4)+"."+ext,bytes:encode(ext)}));
  assert(commitCanvasFiles(editor,vault,files,{x:0,y:0},editor.generation));
  const colors=new Set<string>();
  for(const [index,id] of editor.selectedIds.entries()){
    const item=editor.doc.objects[id];
    assert(item.kind==="attachment");
    const [group]=buildScene(editor.doc,undefined,[id]);
    const labels=group.items.filter(i=>i.kind==="text").filter(i=>i.align==="left");
    const [title,format,bytes]=labels;
    assert(title.text.endsWith("…"));
    assert.equal(format.text.toLowerCase(),formats[index]);
    assert(bytes.text.includes(" B"));
    colors.add(format.color);
    const box=group.filePreview;
    const end=box&&index===0?box.at.x+projectPreviewButton(box).x:attachmentDownloadBox(item).at.x;
    for(const text of labels)assert(text.at.x+text.maxWidth!<=end);
  }
  assert.equal(colors.size,formats.length);
});

test("nested boards stay isolated attachments through undo and ZIP round trips, even for repeated document IDs",async()=>{
  const {signal}=new AbortController();
  const pack=async(editor:EditorSession,vault:AssetVault)=>new Uint8Array(await (await encodeProjectArchive(editor.doc,vault)).arrayBuffer());
  const inner=encode(JSON.stringify({format:"mg-canvas.project",version:3,id:demo.id,
    objects:[{id:"flow-source",kind:"shape",at:{x:17,y:28},label:"inner"}]}));
  const parent=new EditorSession(demo,camera),assets=new AssetVault();
  assert(commitCanvasFiles(parent,assets,[{name:"子画板.MgCanvas",bytes:inner}],{x:10,y:20},parent.generation));
  const bytes=await pack(parent,assets);
  const editor=new EditorSession(demo,camera),vault=new AssetVault();
  assert(commitCanvasFiles(editor,vault,[{name:"父画板.mgcanvas",bytes}],{x:15,y:35},editor.generation));
  const doc=editor.doc,item=doc.objects[editor.selectedIds[0]];
  assert(item.kind==="attachment"&&item.assetId&&resizable(item)&&!rotatable(item));
  assert.equal(doc.order.length,demo.order.length+1);
  const preview=filePreview(item)!;
  assert.equal(preview.format,"mgcanvas");
  const button=projectPreviewButton(preview.box);
  assert(preview.box.at.x+button.x+button.width<attachmentDownloadBox(item).at.x);
  const source=await openProjectPreview(vault,item.assetId,signal);
  assert.equal(source.count,1);
  const saved=await readPreviewBoard(await pack(editor,vault),signal);
  const middle=await readPreviewBoard(saved.vault.get(item.assetId)!.bytes,signal);
  const child=middle.children.get(parent.selectedIds[0])!;
  assert.equal(child.name,"子画板.MgCanvas");assert(child.assetId);
  const raw=middle.vault.get(child.assetId)!.bytes;
  assert.deepEqual(raw,inner);
  const leaf=await readPreviewBoard(raw,signal);
  assert.equal(leaf.children.size,0);
  assert.deepEqual(leaf.document.order,["flow-source"]);
  const node=leaf.document.objects["flow-source"];
  assert(node.kind==="shape"&&node.label==="inner");
  assert.deepEqual(node.at,{x:17,y:28});
  assert.deepEqual(vault.get(item.assetId)!.bytes,bytes);
  assert.equal(editor.doc,doc);assert.equal(editor.history.revision,1);
  editor.undo();assert.deepEqual(editor.doc,demo);
  editor.redo();assert.deepEqual(editor.doc,doc);
});

test("invalid and cancelled nested boards leave the original available and legacy frames compact",async()=>{
  const item={kind:"attachment",id:"old",assetId:"data",name:"old.mgcanvas",at:{x:0,y:0},width:272,height:54,rotation:0} as const;
  assert(!filePreview(item));assert(resizable(item));assert(!rotatable(item));
  assert.equal(previewFormat("old.mgcanvas.exe"),undefined);
  assert.equal(fileFrame("empty.mgcanvas",0).height,66);
  const controller=new AbortController();
  const bytes=encode("broken"),editor=new EditorSession(demo,camera),vault=new AssetVault();
  assert(commitCanvasFiles(editor,vault,[{name:item.name,bytes}],item.at,editor.generation));
  const [id]=vault.assetIds();
  await assert.rejects(openProjectPreview(vault,id,controller.signal));
  controller.abort();
  await assert.rejects(openProjectPreview(vault,id,controller.signal),{name:"AbortError"});
  assert.deepEqual(vault.get(id)?.bytes,bytes);
});

test("old compact PDF attachments only expand on explicit resize and never rotate",()=>{
  const item={kind:"attachment",id:"old",assetId:"data",name:"旧文件.pdf",at:{x:0,y:0},width:272,height:54,rotation:0} as const;
  assert(!filePreview(item));assert(resizable(item));assert(!rotatable(item));
  const large=resizeObject(item,"se",{x:100,y:400},false);
  assert(large?.kind==="attachment"&&filePreview(large));
  const small=resizeObject(large,"se",{x:-900,y:-900},false);
  assert(small?.kind==="attachment"&&filePreview(small));
  assert.deepEqual([small.width,small.height],[PREVIEW_MIN.width,PREVIEW_MIN.height]);
  assert.equal(previewFormat("名字.pdf.exe"),undefined);
  assert.equal(previewFormat("fake.constructor"),undefined);
  assert.equal(fileFrame("空.txt",0).height,66);
});

test("scrolling is bounded, page windows are constant-size and a single page fits",()=>{
  const box={at:{x:0,y:0},width:392,height:454,rotation:0};
  for(const aspect of [.001,.72,1.7,1000]){
    const one=pageLayout(box,{aspect,count:1},.5);
    assert.equal(one.track,0);assert.equal(one.range,0);assert(one.pageHeight<=box.height);
    const info={aspect,count:100_000};
    const start=pageLayout(box,info,-1),end=pageLayout(box,info,2);
    assert(start.track>0&&start.first===0&&start.thumbY===0);
    assert.equal(end.last,info.count-1);
    assert(end.last-end.first<=2);
    assert.equal(end.thumbY+end.thumb,box.height);
    assert(Math.abs(end.top+end.last*end.pitch+end.pageHeight-box.height)<1e-6);
    const scale=previewScale(30000,30000/aspect,1536);
    assert(30000/aspect*scale<=2048&&30000*scale<=1536);
  }
  assert.throws(()=>previewScale(NaN,0,10));
});

test("pager targets tall pages and short slides without overlapping the download button",()=>{
  const box={at:{x:0,y:0},width:410,height:288,rotation:0};
  for(const aspect of [.1,.72,1.78,6]){
    const source={aspect,count:7};
    const initial=pageLayout(box,source,0);
    const buttons=pageControls(box,source,initial);
    assert.deepEqual(buttons.map(b=>b.key),["previous","next"]);
    assert(buttons.every(b=>b.x>=0&&b.x+b.width<box.width-38&&b.y+b.height<0));
    assert.equal(pageControls({...box,width:216},source,initial).length,0);
    for(let page=0;page<source.count;page++){
      const layout=pageLayout(box,source,pagePosition(initial,page));
      assert.equal(layout.current,page);
      if(layout.pageHeight>=box.height)assert(Math.abs(layout.top+page*layout.pitch)<1e-6);
    }
  }
});

test("worksheet tabs follow the current page and leave the scroll thumb above the tab strip",()=>{
  const sheets=Array.from({length:9},(_,i)=>({name:"明细"+i,page:i*3}));
  const source={count:27,aspect:720/488,sheets};
  for(const width of [216,348,612]){
    const box={at:{x:0,y:0},width,height:220,rotation:0};
    const initial=pageLayout(box,source,0);
    for(const [i,sheet] of sheets.entries()){
      const layout=pageLayout(box,source,pagePosition(initial,sheet.page));
      const tabs=pageControls(box,source,layout).filter(b=>typeof b.key==="number");
      assert.equal(tabs.find(b=>b.active)?.label,sheet.name);
      assert(tabs.every(b=>b.x>=0&&b.x+b.width<=width&&b.y>=layout.thumbY+layout.thumb-1e-6));
      if(i>0)assert(tabs.some(b=>b.key===i-1));
      if(i+1<sheets.length)assert(tabs.some(b=>b.key===i+1));
    }
  }
});

test("worksheet navigation only visits nearby tabs and logarithmically many page starts",()=>{
  let reads=0;
  const sheets=Array.from({length:1024},(_,i)=>({name:"表"+i,get page(){reads++;return i*3;}}));
  const source={count:3072,aspect:1.5,sheets};
  const box={at:{x:0,y:0},width:550,height:220,rotation:0};
  const initial=pageLayout(box,source,0);
  for(const page of [0,1,2,3,1400,3071]){
    reads=0;
    const layout=pageLayout(box,source,pagePosition(initial,page));
    const tabs=pageControls(box,source,layout);
    assert.equal(tabs.find(b=>b.active)?.key,Math.floor(page/3));
    assert(reads<=16);
  }
});

test("CSV and TSV keep quoted cells, Chinese, literal formulas and row numbers across pages",async()=>{
  const input='姓名,备注,原值\r\n"李,四","第一行\r\n""引号""",=1+2\r\n';
  assert.deepEqual(delimitedRows(input,","),[{number:1,cells:["姓名","备注","原值"]},
    {number:2,cells:["李,四",'第一行\n"引号"',"=1+2"]}]);
  const signal=new AbortController().signal;
  const pages=await officePages("tsv",encode("甲\t乙\t丙\t丁\t戊\t己\n".repeat(13)),signal);
  assert.equal(pages.length,4);
  const last=pages.at(-1)!;
  assert(last.kind==="grid"&&last.start===5&&last.columns===1&&last.rows[0].number===13);
  const lines=await officePages("txt",encode("一\n".repeat(31)+"\f末页"),signal);
  assert.equal(lines.length,3);
  await assert.rejects(officePages("txt",encode("a\0b"),signal));
  await assert.rejects(officePages("xlsx",encode("not a workbook"),signal));
});

test("leaving a board cancels unfinished previews without stale redraws or changes to its assets",async()=>{
  const editor=new EditorSession(demo,camera),vault=new AssetVault(),bytes=encode("第一行\n".repeat(200));
  assert(commitCanvasFiles(editor,vault,[{name:"长文.txt",bytes}],{x:0,y:0},editor.generation));
  const revision=editor.history.revision,scene=buildScene(editor.doc,undefined,editor.selectedIds);
  let calls=0;
  const previews=new FilePreviews(()=>calls++);
  previews.sync(scene,editor.doc,vault,1,viewport);
  assert(previews.frame(scene[0].id));
  previews.clear();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(previews.frame(scene[0].id),undefined);assert.equal(calls,0);
  assert.equal(editor.history.revision,revision);
  assert.deepEqual(vault.get(vault.assetIds()[0])?.bytes,bytes);
});

function previewBoard(){
  const editor=new EditorSession(demo,camera),vault=new AssetVault();
  assert(commitCanvasFiles(editor,vault,["合同.txt","报表.txt"].map(name=>({name,bytes:encode(name+"\n"+"行\n".repeat(95))})),
    {x:0,y:0},editor.generation));
  const doc=editor.doc,scene=buildScene(doc,undefined,editor.selectedIds);
  const point=(i:number,position:number)=>{
    const item=doc.objects[scene[i].id];
    assert(item.kind==="attachment"&&item.assetId);
    return {id:item.id,assetId:item.assetId,position};
  };
  return {editor,vault,doc,scene,point};
}

test("leaving the viewport immediately releases readers and canvases but retains shared positions",async()=>{
  const {editor,vault,doc,scene,point}=previewBoard(),revision=editor.history.revision;
  let updates=0;
  const files=new FilePreviews(()=>updates++);
  assert(files.receive(doc,point(0,.4)));
  assert(files.receive(doc,point(1,.75)));
  for(const bad of [point(0,NaN),point(0,1.1),point(0,-.2),{...point(0,.2),assetId:point(1,0).assetId}])
    assert.equal(files.receive(doc,bad),false);
  files.sync(scene,doc,vault,1,viewport);
  await new Promise(resolve=>setImmediate(resolve));
  const first=files.frame(scene[0].id)!;
  assert.equal(first.position,.4);
  assert.equal(files.frame(scene[1].id)?.position,.75);
  const canvas={width:384,height:512} as HTMLCanvasElement;
  first.pages.set(0,canvas);
  // A cached pan has no fresh scene query. A selected file can still be in its margin.
  const edge={min:{x:first.box.at.x+first.box.width,y:0},max:{x:1000,y:900}};
  files.cull(edge,1,id=>scene.find(group=>group.id===id));
  assert(first.controller.signal.aborted);
  assert.equal(first.source,undefined);
  assert.equal(first.pages.size,0);
  assert.deepEqual([canvas.width,canvas.height],[0,0]);
  assert.equal(files.hasFrames,false);
  const before=updates;
  assert(files.receive(doc,point(0,.9)));
  files.sync(scene,doc,vault,1,edge);
  assert.equal(files.hasFrames,false);
  assert.equal(updates,before);
  files.sync(scene,doc,vault,1,viewport);
  assert.notEqual(files.frame(scene[0].id),first);
  assert.equal(files.frame(scene[0].id)?.position,.9);
  files.suspend();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(updates,before);
  assert.equal(files.hasFrames,false);
  assert.deepEqual(files.snapshot(doc),[point(0,.9),point(1,.75)]);
  assert.equal(editor.history.revision,revision);
  files.clear();
  assert.deepEqual(files.snapshot(doc),[]);
});

test("only visible preview pixels open a reader, even with selection, rotation or small zoom",()=>{
  const {doc,scene,vault}=previewBoard();
  const files=new FilePreviews(()=>{});
  const group=scene[0],box=group.filePreview!;
  let reads=0;
  const get=vault.get.bind(vault);
  vault.get=id=>{reads++;return get(id);};
  // Only the title can be seen. The preview itself begins at the lower edge.
  files.sync([group],doc,vault,1,{min:{x:0,y:0},max:{x:600,y:box.at.y}});
  files.sync(scene,doc,vault,.05,viewport);
  const rotated={...group,filePreview:{at:{x:0,y:0},width:400,height:400,rotation:Math.PI/4}};
  const corner={min:{x:0,y:0},max:{x:30,y:30}};
  assert(!files.hasVisible([rotated],corner,1));
  files.sync([rotated],doc,vault,1,corner);
  assert.equal(reads,0);
  files.sync([rotated],doc,vault,1,viewport);
  assert.equal(reads,1);
  files.cull(viewport,.05,()=>rotated);
  assert(!files.hasFrames);
  files.sync(scene,doc,vault,1,viewport);
  files.sync([],doc,vault,1,viewport);
  assert(!files.hasFrames);
});

test("room scrolls reconcile changes during join, coalesce gestures, ignore stale echoes and never loop",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const {doc,point}=previewBoard();
  const host=new FilePreviews(()=>{}),guest=new FilePreviews(()=>{});
  const signal=new AbortController();
  const a=new ShareFileScroll(host,signal.signal),b=new ShareFileScroll(guest,signal.signal);
  const fromHost:Record<string,unknown>[]=[],fromGuest:Record<string,unknown>[]=[];
  host.receive(doc,point(0,.8));
  b.enable(0,{send:m=>fromGuest.push({...m})},doc);
  b.receive(0,doc,{initial:host.snapshot(doc)});
  assert.deepEqual(guest.snapshot(doc),[point(0,.8)]);
  host.receive(doc,point(0,0));
  a.enable(1,{send:m=>fromHost.push({...m})},doc);
  b.receive(0,doc,fromHost.shift()!);
  assert.deepEqual(guest.snapshot(doc),[]);
  for(let i=1;i<=40;i++)guest.onScroll!(point(0,i/50));
  t.mock.timers.tick(34);
  assert.equal(fromGuest.length,1);
  a.receive(1,doc,fromGuest.shift()!);
  assert.deepEqual(host.snapshot(doc),[point(0,.8)]);
  guest.receive(doc,point(0,.9));guest.onScroll!(point(0,.9));
  t.mock.timers.tick(34);
  b.receive(0,doc,fromHost.shift()!);
  assert.deepEqual(guest.snapshot(doc),[point(0,.9)]);
  a.receive(1,doc,fromGuest.shift()!);
  b.receive(0,doc,fromHost.shift()!);
  a.receive(2,doc,{value:point(0,.3),ticket:1});
  a.receive(1,doc,{value:point(0,2),ticket:4});
  assert.deepEqual(host.snapshot(doc),guest.snapshot(doc));
  t.mock.timers.tick(100);
  assert.equal(fromGuest.length+fromHost.length,0);
  host.onScroll!(point(0,.5));signal.abort();t.mock.timers.tick(100);
  assert.equal(fromHost.length,0);assert.equal(guest.onScroll,undefined);
});

test("slow peers keep one pending scroll per file without dropping edits or member pointers",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const output:string[]=[],applied:number[]=[];
  let resume!:()=>void;
  const hold=new Promise<void>(resolve=>{resume=resolve;});
  const stream=new ShareStream(async frame=>{output.push(frame);await hold;},()=>assert.fail());
  stream.send({kind:"edit"});
  stream.send({kind:"pointer"},1);
  let blocked=true;
  const inbox=new EditInbox<number>({apply:(_,v)=>applied.push(v),blocked:()=>blocked,failed:()=>assert.fail()});
  for(let i=0;i<400;i++){
    const key=String(i%2);
    stream.send({i},key);
    inbox.push({peer:1,size:41,message:i,latest:key});
    if(i===100)inbox.push({peer:1,size:12,message:-1});
  }
  blocked=false;t.mock.timers.tick(17);
  assert.deepEqual(applied,[-1,398,399]);
  resume();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(output.map(x=>JSON.parse(x.slice(1))),[{kind:"edit"},{kind:"pointer"},{i:398},{i:399}]);
  inbox.close();stream.close();
});

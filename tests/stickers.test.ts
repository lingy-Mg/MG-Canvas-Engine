import {test} from "node:test";
import assert from "node:assert/strict";
import {demo} from "../app/demo.ts";
import {builtInStickers} from "../app/stickers.ts";
import {StickerTool,type StickerView} from "../app/sticker-tool.ts";
import {ViewState} from "../app/react/workspace-ui.ts";
import {AssetVault,inspectImage,type ImageHeader} from "../features/image-assets.ts";
import {importSticker} from "../features/standalone.ts";
import {editStickers,emptyStickers,presetIds,stickerSets,ungroupedStickers,type StickerEdit} from "../features/sticker-library.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {EditorSession} from "../session/editor.ts";
import {png} from "./fixtures/images.ts";

const upload=(id:string,hash=id)=>({id,name:id,hash,size:1,preview:new Blob([hash])});
const library=(...changes:StickerEdit[])=>changes.reduce(editStickers,emptyStickers());
const groups=():StickerEdit[]=>[{kind:"addGroup",id:"a",name:"  周例会 "},{kind:"addGroup",id:"b",name:"读书会"}];

test("placing one sticker clears the choice and keeps the panel and pin, even without local storage",()=>{
  const view=new ViewState<StickerView|undefined>(undefined),point={x:200,y:150};
  const [{sticker:a},{sticker:b}]=builtInStickers(true);
  const placed:string[]=[];
  let ready=false;
  const tool=new StickerTool({view,viewport:{} as HTMLElement,canvas:{focus(){}} as HTMLCanvasElement,
    prepare:()=>ready,submit:item=>{if(!ready)return false;placed.push(item.id);return true;},
    refresh(){},zoom:()=>1,opacity:()=>1});
  tool.show();
  tool.choose(a);tool.place(a,point);
  assert.equal(view.read()?.armed,undefined);
  ready=true;
  tool.choose(a);tool.place(a,point);
  assert.ok(tool.visible&&!tool.armed);
  tool.setPin(point);
  tool.choose(a);tool.choose(b);
  assert.equal(view.read()?.armed,b);
  tool.place(b,point);
  assert.deepEqual(placed,[a.id,b.id]);
  assert.ok(tool.visible&&!tool.armed);
  assert.deepEqual(view.read()?.pin,point);
  tool.choose(b);
  assert.ok(tool.cancel()&&tool.visible&&!tool.armed);
  tool.choose(a);tool.dismiss();
  assert.ok(tool.visible&&!tool.armed);
  assert.equal(tool.cancel(),false);
  tool.close();
  assert.ok(!tool.visible);
  tool.show();
  assert.deepEqual(view.read()?.pin,point);
  assert.equal(view.read()?.armed,undefined);
  tool.setPin();
  assert.ok(tool.visible);
  tool.dismiss();
  assert.ok(!tool.visible);
});

test("stickers include distinct office and study phrases with optional labels",async()=>{
  const words=builtInStickers(true),plain=builtInStickers(false);
  const again=builtInStickers(true);
  words.forEach(({sticker,group},i)=>{
    assert.equal(again[i].sticker.preview,sticker.preview);
    assert.equal(plain[i].sticker.preview===sticker.preview,group==="faces");
  });
  assert.equal(new Set(presetIds).size,28);
  assert.deepEqual(words.filter(p=>p.group==="office").map(p=>p.sticker.name),
    ["收到","待确认","进行中","已完成","请修改","卡住了","快到期","辛苦了"]);
  assert.deepEqual(words.filter(p=>p.group==="study").map(p=>p.sticker.name),
    ["划重点","有疑问","想通了","记笔记","易错点","待复习","再练一次","掌握了"]);
  assert.deepEqual(plain.slice(0,3).map(p=>p.sticker.name),["点赞","五角星","笑脸"]);
  for(const {sticker,group} of [...words,...plain]){
    const svg=await sticker.preview.text();
    assert.deepEqual(inspectImage(new TextEncoder().encode(svg)),{mime:"image/svg+xml",width:512,height:512});
    assert.doesNotMatch(svg,/<script|<foreignObject|\shref=|\sonload=/i);
    assert.equal(svg.includes("<text"),!!sticker.words);
    if(sticker.words){assert.notEqual(group,"faces");assert(svg.includes(sticker.name));}
  }
  assert.equal(plain.filter(s=>s.sticker.words).length,0);
});

test("groups reference shared stickers, retain order and distinguish add, move, remove and delete",()=>{
  const initial=library(...groups(),{kind:"upload",items:[upload("photo"),upload("copy","photo")],group:"a"},
    {kind:"join",group:"a",ids:["star","photo","book"]});
  assert.deepEqual(initial.groups[0],{id:"a",name:"周例会",items:["photo","star","book"]});
  assert.equal(initial.uploads.length,1);
  const sorted=editStickers(initial,{kind:"sort",group:"a",id:"book",before:"photo"});
  assert.deepEqual(sorted.groups[0].items,["book","photo","star"]);
  const joined=editStickers(sorted,{kind:"join",group:"b",ids:["photo","book"]});
  const moved=editStickers(joined,{kind:"join",group:"b",ids:["star","book"],from:"a"});
  assert.deepEqual(moved.groups.map(g=>g.items),[["photo"],["photo","book","star"]]);
  const removed=editStickers(moved,{kind:"remove",ids:["photo"],group:"b"});
  assert.deepEqual(ungroupedStickers(removed),[]);
  const deleted=editStickers(removed,{kind:"deleteGroup",id:"a"});
  assert.deepEqual(ungroupedStickers(deleted),["photo"]);
  assert.deepEqual(initial.groups[0].items,["photo","star","book"]);
  assert.throws(()=>editStickers(deleted,{kind:"join",group:"a",ids:["star"]}),/missing/);
  assert.throws(()=>editStickers(deleted,{kind:"join",group:"b",ids:["copy"]}),/missing/);
});

test("one edit saves a new group together with its members or leaves no partial data",()=>{
  const before=library(...groups());
  assert.throws(()=>editStickers(before,{kind:"upload",items:[upload("photo")],group:"c",newGroup:"读书会"}),/duplicate-group/);
  assert.throws(()=>editStickers(before,{kind:"join",ids:["missing"],group:"c",newGroup:"周报"}),/missing/);
  assert.equal(before.uploads.length,0);
  assert.equal(before.groups.length,2);
  const next=editStickers(before,{kind:"upload",items:[upload("photo")],group:"c",newGroup:"周报"});
  assert.deepEqual(next.groups.at(-1),{id:"c",name:"周报",items:["photo"]});
});

test("rename, replacement, favorites and bounded history follow identities, not file names",()=>{
  const initial=library(...groups(),{kind:"sortGroup",id:"b",before:"a"},{kind:"nameGroup",id:"b",name:"备考"},
    {kind:"upload",items:[upload("photo"),upload("other")],group:"b"},{kind:"favorite",ids:["star","photo"],on:true},
    {kind:"rename",id:"photo",name:"  复习 "},{kind:"replace",item:upload("photo","new")},
    {kind:"used",id:"star"},{kind:"used",id:"photo"},{kind:"used",id:"star"});
  assert.equal(initial.groups[0].name,"备考");
  assert.deepEqual(initial.recent,["star","photo"]);
  assert.equal(initial.uploads.find(s=>s.hash==="new")?.name,"复习");
  assert.throws(()=>editStickers(initial,{kind:"nameGroup",id:"b",name:" 周例会"}),/duplicate-group/);
  assert.throws(()=>editStickers(initial,{kind:"nameGroup",id:"b",name:" "}),/name/);
  assert.throws(()=>editStickers(initial,{kind:"replace",item:upload("photo","other")}),/duplicate-image/);
  const next=editStickers(initial,{kind:"delete",ids:["star","photo"]});
  assert.deepEqual(next.groups[0].items,["other"]);
  assert.deepEqual(next.favorites,["star"]);
  assert.deepEqual(next.recent,["star"]);
  assert.equal(editStickers(next,{kind:"used",id:"photo"}),next);
  const all=library(...presetIds.map(id=>({kind:"used",id} as const)));
  assert.equal(all.recent.length,24);
  assert.equal(all.recent[0],stickerSets.study.at(-1));
});

test("stamps embed original bytes as ordinary centered images, share assets, undo and reopen independently of the library",async()=>{
  const editor=new EditorSession(demo,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault();
  const place=(data:Uint8Array)=>importSticker({editor,vault,expected:editor.generation,at:{x:200,y:150},
    read:async()=>data,decode:async (_:Uint8Array,h:ImageHeader)=>({width:h.width,height:h.height,handle:1}),dispose:()=>{}});
  const svg=new Uint8Array(await builtInStickers(true).at(-1)!.sticker.preview.arrayBuffer());
  const a=await place(svg),b=await place(svg),c=await place(new Uint8Array(Buffer.from(png,"base64")));
  assert(a&&b&&c);
  assert.deepEqual(a.image.at,{x:128,y:78});
  assert.equal(a.image.shadow,false);
  assert.equal(a.asset.id,b.asset.id);assert.notEqual(a.image.id,b.image.id);
  assert.deepEqual([c.image.width,c.image.height,c.image.at],[144,90,{x:128,y:105}]);
  editor.undo();assert(!editor.doc.objects[c.image.id]);assert(editor.doc.objects[a.image.id]);
  editor.redo();assert(editor.doc.objects[c.image.id]);
  const reopened=decodeProject(encodeProject(editor.doc,vault));
  assert.deepEqual(reopened.document.objects[c.image.id],c.image);
  assert.deepEqual(new AssetVault(reopened.assets).get(a.asset.id)?.bytes,svg);
});

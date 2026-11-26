import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import test from "node:test";
import {AssetVault} from "../features/image-assets.ts";
import {decodeProject,encodePagedProject,encodeProject,MAX_PROJECT_PAGES} from "../platform/project.ts";
import {MemoryDocumentStore,SaveCoordinator} from "../platform/store.ts";
import {jpeg,png} from "./fixtures/images.ts";
import {mixed} from "./fixtures/mixed.ts";

function picturePage(id:string,title:string,mime:"image/png"|"image/jpeg",base64:string){
  const meta={...mixed.assets["asset-1"],mime,pixelWidth:8,pixelHeight:5};
  const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
  const document={...mixed,assets:{[meta.id]:meta},objects:{...mixed.objects,picture:{...mixed.objects.picture,shadow:false as const}}};
  return {id,title,document,assets:[{meta,bytes}]};
}

test("manual project copies retain all pages with independent image IDs and current edits",async()=>{
  const pages=[picturePage("first","总览","image/png",png),picturePage("second","细节","image/jpeg",jpeg)];
  const names={title:"多页工程",fileName:"example.mgcanvas"};
  const document={...pages[1].document,theme:"edited"};
  const activePageId="second";
  const save=new SaveCoordinator(new MemoryDocumentStore());
  await save.saveProject("manual",{document,generation:Symbol(),revision:1,pages,activePageId,names},new AssetVault(pages[1].assets));
  const reopened=await save.reopenProject("manual");
  assert.ok(reopened?.pages);
  assert.equal(reopened.activePageId,activePageId);
  assert.equal(reopened.title,names.title);
  assert.equal(reopened.fileName,names.fileName);
  assert.deepEqual(reopened.pages,[pages[0],{...pages[1],document}]);
  assert.equal(reopened.document,reopened.pages[1].document);
  assert.equal(reopened.assets,reopened.pages[1].assets);
  const legacy=decodeProject(encodeProject(pages[0].document,new AssetVault(pages[0].assets)));
  assert.equal(legacy.pages,undefined);
  assert.deepEqual(legacy.document,pages[0].document);
});

test("paged projects reject missing, duplicate and dangling IDs and invalid inactive images",()=>{
  const page=picturePage("first","总览","image/png",png);
  const other={...page,id:"second"};
  for(const [pages,active] of [
    [[],page.id],[[page],"missing"],[[page],""],[[page,{...page,title:"重复"}],page.id],
    [[{...page,id:""}],""],[[{...page,title:" "}],page.id],
    [Array.from({length:MAX_PROJECT_PAGES+1},(_,i)=>({...page,id:"p"+i})),"p0"],
  ] as const)assert.throws(()=>encodePagedProject(pages,active),/页面|活动页/);
  assert.throws(()=>encodePagedProject([{...page,assets:[]},other],other.id),/图片/);
  const original=encodePagedProject([page,other],other.id);
  const readMutated=(change:(wire:ReturnType<typeof JSON.parse>)=>void)=>{
    const wire=JSON.parse(original);change(wire);return decodeProject(JSON.stringify(wire));
  };
  assert.throws(()=>readMutated(wire=>{wire.pages[0].id=wire.activePageId;}),/重复/);
  assert.throws(()=>readMutated(wire=>{wire.activePageId="missing";}),/活动页/);
  assert.throws(()=>readMutated(wire=>{wire.pages[0].assets["asset-1"]="!!!!";}),/图片/);
  assert.throws(()=>readMutated(wire=>{wire.pages[0].assets["asset-1"]="AAAA";}),/PNG/);
  assert.throws(()=>readMutated(wire=>{delete wire.pages[0].assets["asset-1"];}),/图片/);
});

test("the seven-page architecture project preserves every original diagram",()=>{
  const dir=new URL("../docs/fixtures/MG-Canvas-架构与流程/",import.meta.url);
  const merged=decodeProject(readFileSync(new URL("MG-Canvas-架构与流程.mgcanvas",dir),"utf8"));
  const pages=readdirSync(dir).filter(name=>/^0[1-7]-.*\.mgcanvas$/u.test(name)).map(name=>{
    const project=decodeProject(readFileSync(new URL(name,dir),"utf8"));
    return {id:"p"+name.slice(0,2),title:name.slice(0,-9).replace("-"," "),document:project.document,assets:project.assets};
  });
  assert.equal(pages.length,7);
  assert.deepEqual(merged.pages,pages);
  assert.equal(merged.activePageId,"p05");
  assert.equal(merged.document,merged.pages?.[4].document);
});

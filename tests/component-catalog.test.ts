import {test} from "node:test";
import assert from "node:assert/strict";
import {assertDocument,FILE_ASSET_MIME,type BoardDocument} from "../core/document.ts";
import {createHistory,dispatch,undo,redo} from "../core/history.ts";
import {shapePreset} from "../features/flow.ts";
import {componentPatches,defineComponent,insertComponent,inspectComponents,removeComponent,renameComponent,
  selectionDefinition,insertFragment,updateComponent} from "../features/component-definitions.ts";
import {portableComponent,stageComponent} from "../features/portable-component.ts";
import {groupUnit} from "../core/flow-groups.ts";
import {scopeContents} from "../features/automation-scopes.ts";
import {AssetVault,releaseObjectAssets} from "../features/image-assets.ts";
import {writeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import {runDiskTool} from "../app/desktop-disk-tools.ts";
import {animatedGif} from "./fixtures/images.ts";

const yes=()=>true;
const blank:BoardDocument={schemaVersion:1,id:"board",theme:"paper",objects:{},order:[],assets:{}};
const one=shapePreset("process",{x:150,y:180},"one"),two=shapePreset("process",{x:412,y:180},"two");
const pair:BoardDocument={...blank,objects:{one,two},order:["one","two"]};

test("ordinary selections save without changing the canvas, place as native groups and survive rename/delete",async()=>{
  const name="01 · 素材分组",next="2 号样本";
  const state=dispatch(createHistory(pair),{label:"保存",patches:defineComponent(pair,"one",name,yes,["two"])}).state;
  assert.deepEqual(state.doc.objects,pair.objects);
  assert.equal(state.doc.componentDefinitions?.[name].kind,"fragment");
  assert.equal(inspectComponents(state.doc,{name},yes).components[0].memberCount,2);
  assert.throws(()=>updateComponent(state.doc,name,"x",yes),/独立/);
  assert.throws(()=>insertComponent(state.doc,{name,newId:"item",linked:true},yes),/独立/);
  const renamed=dispatch(state,{label:"改名",patches:renameComponent(state.doc,name,next,yes)}).state;
  assert.deepEqual(undo(renamed).state.doc,state.doc);
  const saved=await readProjectInput(await writeProjectArchive(renamed.doc,new Map()));
  const copy=insertComponent(saved.document,{name:next,newId:"primary",x:0,y:12},yes);
  assert.equal(copy.mapping.one,"primary");
  const h=dispatch(createHistory(saved.document),{label:"放置",patches:componentPatches(saved.document,copy)}).state;
  assert.deepEqual(groupUnit(h.doc,Object.keys(copy.groups)[0]),["primary",copy.mapping.two]);
  const removed=dispatch(h,{label:"移除",patches:removeComponent(h.doc,next)}).state;
  assert.equal(removed.doc.order.length,4);
  assert.equal(removed.doc.componentDefinitions,undefined);
  assert.deepEqual(redo(undo(removed).state).state.doc,removed.doc);
  assert.throws(()=>selectionDefinition(pair,["one","two"],id=>id!=="two"),/锁定/);
  assert.throws(()=>defineComponent(pair,"one","__proto__",yes));
});

test("section selection retains transparency and its contained scope; a copied group restores defaults and rewrites refs",()=>{
  const section={kind:"section",color:"blue",at:{x:0,y:0},width:800,height:500,title:"透明区域",description:"",id:"border",rotation:0,transparent:true} as const;
  const program={language:"ts",source:'console.log("two")',refs:{label:"two"}} as const;
  const doc:BoardDocument={...pair,schemaVersion:7,objects:{...pair.objects,border:section},order:["border",...pair.order],
    flowGroups:{baseVersion:7,members:{pair:["one","two"]}},automation:{globals:{secret:"private"},
    nodes:{pair:{data:{amount:42},defaults:{amount:0}},one:{program}}}};
  assertDocument(doc);
  const def=selectionDefinition(doc,["border"],yes);
  assert.deepEqual(def.members.order,["border","one","two"]);
  assert.equal(def.members.automation?.globals,undefined);
  const h=dispatch(createHistory(doc),{label:"保存",patches:defineComponent(doc,"pair","组",yes)}).state;
  assert.deepEqual(h.doc.componentDefinitions?.["组"].members.order,["one","two"]);
  const copy=insertFragment(h.doc,def,{name:"区域",newId:"border2",x:1200,y:100});
  const placed=dispatch(h,{label:"放置",patches:componentPatches(h.doc,copy)}).state;
  assert.equal((placed.doc.objects.border2 as typeof section).transparent,true);
  assert.deepEqual(new Set(scopeContents(placed.doc,"border2")),new Set([copy.mapping.one,copy.mapping.two]));
  const nodes=placed.doc.automation!.nodes!;
  assert.equal(nodes[Object.keys(copy.groups)[0]].data!.amount,0);
  assert.equal(nodes.pair.data!.amount,42);
  assert.equal(nodes[copy.mapping.one].program!.refs!.label,copy.mapping.two);
  assert.equal(nodes[copy.mapping.one].program!.source,program.source);
});

test("portable GIF and original attachments deduplicate across boards, reload, roll back and release only when unused",async()=>{
  const gif={id:"anim",mime:"image/gif",pixelWidth:80,pixelHeight:64} as const;
  const file={id:"bin",mime:FILE_ASSET_MIME,byteLength:4} as const;
  const img={id:"photo",kind:"image",assetId:gif.id,width:160,height:128,at:{x:0,y:0},rotation:0} as const;
  const paper={id:"manual",kind:"attachment",assetId:file.id,width:320,height:200,at:{x:180,y:0},rotation:0,name:"手册.pdf"} as const;
  const board:BoardDocument={...blank,id:"source",schemaVersion:6,objects:{photo:img,manual:paper},order:["photo","manual"],assets:{anim:gif,bin:file}};
  const vault=new AssetVault([{meta:gif,bytes:Uint8Array.from(Buffer.from(animatedGif,"base64"))},{meta:file,bytes:new Uint8Array([1,2,3,4])}]);
  const packet=portableComponent(board,selectionDefinition(board,board.order,yes),vault);
  const target=new AssetVault();
  let h=createHistory(blank);
  const name="媒体";
  const current=()=>h.doc;
  assert.equal(stageComponent(blank,name,packet,target,()=>false,()=>blank),false);
  assert.deepEqual(target.assetIds(),[]);
  const damaged=structuredClone(packet);
  damaged.assets[1].bytes[0]=42;
  assert.equal(packet.assets[1].bytes[0],1);
  assert.throws(()=>stageComponent(blank,name,{...packet,assets:packet.assets.slice(1)},target,()=>true,current),/缺失/);
  for(let i=0;i<3;i++){
    stageComponent(h.doc,name,packet,target,(value,patches)=>{
      if(!i)patches.push({op:"setComponentDefinition",name,value});
      else patches.push(...componentPatches(h.doc,insertFragment(h.doc,value,{name,newId:"copy"+i})));
      h=dispatch(h,{label:"带入",patches}).state;
      return true;
    },current);
    assert.equal(target.assetIds().length,2);
  }
  const reloaded=await readProjectInput(await writeProjectArchive(h.doc,target.capture(h.doc)));
  assert.equal(reloaded.assets.length,2);
  const again=new AssetVault(reloaded.assets);
  assert.ok(again.hasAnimations);
  assert.deepEqual(again.get(again.assetIds().find(id=>!again.isAnimated(id))!)!.bytes,new Uint8Array([1,2,3,4]));
  assert.equal(removeComponent(h.doc,name).length,1);
  assert.deepEqual(releaseObjectAssets(h.doc,new Set(h.doc.order)),[]);
  const libraryOnly=dispatch(h,{label:"清画布",patches:h.doc.order.map(id=>({op:"removeObject" as const,id}))}).state.doc;
  assert.equal(removeComponent(libraryOnly,name).length,3);
  // A second unplaced definition still owns both originals after the first is deleted.
  const shared=dispatch(createHistory(libraryOnly),{label:"另存组件",patches:[
    {op:"setComponentDefinition",name:"副本",value:libraryOnly.componentDefinitions![name]}
  ]}).state;
  const retained=dispatch(shared,{label:"删除原定义",patches:removeComponent(shared.doc,name)}).state;
  assert.deepEqual(retained.doc.assets,shared.doc.assets);
  const released=dispatch(retained,{label:"删除最后的定义",patches:removeComponent(retained.doc,"副本")}).state;
  assert.equal(Object.keys(released.doc.assets).length,0);
  assert.deepEqual(undo(released).state.doc,retained.doc);
});

test("global placements carry TS modules privately, remap internal references, and never bind to coincident external IDs",()=>{
  const source='const caption: string = "outside"; console.log(caption)';
  const doc:BoardDocument={...pair,objects:{...pair.objects,outside:shapePreset("process",{x:725,y:165},"outside")},
    order:[...pair.order,"outside"],automation:{globals:{auth:"personal"},modules:{tax:"export const rate=0.1",other:"private"},
      nodes:{one:{program:{language:"ts",source,moduleNames:["tax"],refs:{local:"two",external:"outside"}}},
        two:{data:{qty:14},defaults:{qty:3}}}}};
  assertDocument(doc);
  const def=selectionDefinition(doc,["one","two"],yes);
  const packet=portableComponent(doc,def,new AssetVault());
  assert.equal(packet.definition.members.automation?.globals,undefined);
  assert.equal(packet.definition.members.automation?.modules?.other,undefined);
  const target:BoardDocument={...doc,automation:{modules:{tax:"export const rate=99"}}};
  const placed=insertFragment(target,packet.definition,{name:"测试",newId:"example"});
  const result=dispatch(createHistory(target),{label:"测试",patches:componentPatches(target,placed)}).state.doc;
  const program=result.automation?.nodes?.example.program;
  assert.deepEqual(program?.refs,{local:placed.mapping.two,external:null});
  assert.equal(program?.source,source);
  assert.equal(program?.modules?.tax,doc.automation!.modules!.tax);
  assert.equal(result.automation?.modules?.tax,target.automation!.modules!.tax);
  assert.equal(result.automation?.nodes?.[placed.mapping.two].data?.qty,3);
});

test("MCP operations save, rename and place a mixed TS selection in one disk transaction",async()=>{
  const operations=[
    {op:"create",value:one},
    {op:"create",value:two},
    {op:"setVariables",id:"one",defaults:{amount:0},data:{amount:22}},
    {op:"setProgram",id:"one",language:"ts",source:'const step: number = 1; self.data.amount += step; canvas.get("view").text = String(self.data.amount)',refs:{view:"two"}},
    {op:"defineComponent",name:"单据",id:"one",members:["two"]},
    {op:"renameComponent",name:"单据",newName:"发票 1"},
    {op:"insertComponent",name:"发票 1",newId:"invoiceB",x:1080,y:0},
    {op:"inspectComponents",name:"发票 1"},
    {op:"runAutomation",id:"invoiceB"}
  ];
  const created=await runDiskTool("new",{arguments:{operations}},new Uint8Array());
  const {document}=await readProjectInput(await created.output!.bytes());
  assert.equal(document.componentDefinitions?.["发票 1"].kind,"fragment");
  assert.equal(document.automation?.nodes?.one.data?.amount,22);
  assert.equal(document.automation?.nodes?.invoiceB.data?.amount,1);
  const view=document.automation?.nodes?.invoiceB.program?.refs?.view;
  assert.ok(view&&view!=="two"&&document.objects[view]);
  const output=document.objects[view];
  assert.ok(output.kind==="shape"&&output.label==="1");
  assert.deepEqual(document.objects.two,two);
  assert.ok(Object.values(document.flowGroups!.members).some(ids=>ids.includes(view)&&ids.includes("invoiceB")));
});

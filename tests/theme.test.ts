import assert from "node:assert/strict";
import { test } from "node:test";
import type {BoardDocument,MindMap,Topic} from "../core/document.ts";
import {AssetVault} from "../features/image-assets.ts";
import {MIND_THEMES,withBranchLayout,withTopicDate} from "../features/mindmap.ts";
import {layoutMap} from "../features/mindmap-layout.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {canvasThemes,contrastRatio,diagramInk,parseTheme,resolveTheme} from "../platform/theme.ts";
import {buildScene,topicPaint} from "../scene/board.ts";
import {mindPalette} from "../scene/mindmap-palette.ts";

const workspaces=["light","dark"] as const;
function sampleMap():MindMap{
  const topics:Record<string,Topic>={};
  function add(id:string,childIds:string[]){topics[id]={id,text:id,childIds,collapsed:false};}
  const branches=Array.from({length:6},(_,i)=>`branch-${i}`);
  add("root",branches);
  for (const id of branches){
    add(id,[id+"-child"]);
    add(id+"-child",[id+"-leaf"]);
    add(id+"-leaf",[]);
  }
  return {id:"palette-test",kind:"mindmap",origin:{x:0,y:0},rootId:"root",layout:"right",topics,branchColors:[5,0,3,2,4,1]};
}
const board=(map:MindMap):BoardDocument=>({schemaVersion:1,id:"test-board",theme:"paper",assets:{},order:[map.id],objects:{[map.id]:map}});

test("workspace preference is independent of document and follows system only in automatic mode",()=>{
  assert.equal(parseTheme(null),"dark");
  assert.equal(parseTheme("unknown"),"dark");
  assert.equal(parseTheme("dark"),"dark");
  assert.equal(parseTheme("light"),"light");
  assert.equal(parseTheme("system"),"system");
  assert.equal(resolveTheme("system",true),"dark");
  assert.equal(resolveTheme("system",false),"light");
  assert.equal(resolveTheme("light",true),"light");
  assert.equal(resolveTheme("dark",false),"dark");
});
test("canvas feedback and automatic diagram text have accessible contrast",()=>{
  for(const colors of Object.values(canvasThemes)){
    assert.ok((contrastRatio(colors.accent,colors.bg)??0)>=3);
    assert.ok((contrastRatio(colors.hover,colors.bg)??0)>=3);
    assert.ok((contrastRatio(colors.guide,colors.bg)??0)>=3);
    assert.ok((contrastRatio(colors.spacing,colors.bg)??0)>=4.5);
    assert.ok((contrastRatio(colors.ink,colors.bg)??0)>=4.5);
    assert.ok((contrastRatio(colors.ink,colors.table)??0)>=4.5);
    assert.ok((contrastRatio(colors.mutedInk,colors.bg)??0)>=4.5);
    assert.ok((contrastRatio(colors.placeholderInk,colors.placeholder)??0)>=4.5);
  }
  assert.equal(diagramInk("#112238","light"),canvasThemes.dark.ink);
  assert.equal(diagramInk("#eee","dark"),canvasThemes.light.ink);
  for(const theme of workspaces)for(const fill of ["#222","#717989","#2075aa","#ddd","#228822"]){
    assert.ok(contrastRatio(diagramInk(fill,theme),fill)!>=4.5);
  }
});

test("all mind palettes carry six readable branch inks from tinted subtopics to unfilled details",()=>{
  for(const theme of MIND_THEMES){
    const map={...sampleMap(),theme},rows=layoutMap(map),items=buildScene(board(map))[0].items;
    const lines=items.filter(item=>item.kind==="path"),boxes=items.filter(item=>item.kind==="box");
    const labels=items.filter(item=>item.kind==="nodeLabel");
    assert.equal(lines.length,rows.length-1);
    for(const workspace of workspaces){
      const {ink,bg}=canvasThemes[workspace],colors=mindPalette(theme,workspace);
      assert.equal(new Set(colors.branches.map(branch=>branch.detailInk)).size,6);
      let lineIndex=0;
      for(const [i,row] of rows.entries()){
        const paint=topicPaint(map,row.topic,row,workspace),box=boxes[i],label=labels[i];
        const expectedInk=row.depth===0?canvasThemes.dark.ink:row.depth===1?ink:colors.branches[map.branchColors![row.branch]].detailInk;
        assert.equal(paint.textColor,expectedInk);
        assert.equal(workspace==="dark"?label.darkColor??label.color:label.color,expectedInk);
        assert.equal(workspace==="dark"?box.darkFill??box.fill:box.fill,paint.fill);
        assert.equal(workspace==="dark"?box.darkStroke??box.stroke:box.stroke,paint.stroke);
        assert(contrastRatio(paint.textColor,paint.fill==="transparent"?bg:paint.fill)!>=4.5);
        if(row.depth===0){
          assert.equal(paint.fill,colors.root.fill);
          if(workspace==="dark"){
            assert(contrastRatio(paint.fill,bg)!>1.2);
            assert(contrastRatio(paint.stroke,paint.fill)!>=3);
          }
          continue;
        }
        const branch=colors.branches[map.branchColors![row.branch]],path=lines[lineIndex++];
        assert.equal(workspace==="dark"?path.darkColor:path.color,branch.line);
        assert(contrastRatio(branch.line,bg)!>=3);
        if(row.depth===3){
          assert.equal(paint.fill,"transparent");assert(paint.underline&&box.underline&&path.junction);
          assert.equal(paint.stroke,branch.line);
        }else{
          const frame=row.depth===1?branch.primary:branch.secondary;
          assert.equal(paint.fill,frame.fill);assert.equal(paint.stroke,frame.stroke);
          assert(contrastRatio(branch.primary.fill,bg)!>contrastRatio(branch.secondary.fill,bg)!);
          if(workspace==="dark"){
            assert(contrastRatio(paint.stroke,bg)!>=3);
            assert(contrastRatio(branch.primary.stroke,bg)!>contrastRatio(branch.secondary.stroke,bg)!);
          }
        }
      }
    }
  }
});

test("red and blue branches keep the same dominant channel in the fill and detail text",()=>{
  const rgb=(hex:string)=>hex.slice(1).match(/../g)!.map(channel=>parseInt(channel,16));
  for(const workspace of workspaces){
    const branches=mindPalette("spectrum",workspace).branches;
    for(const [slot,dominant] of [[0,0],[4,2]]){
      const {primary,secondary,detailInk}=branches[slot];
      for(const color of [primary.fill,secondary.fill,detailInk]){
        const channels=rgb(color);
        assert.equal(channels.indexOf(Math.max(...channels)),dominant);
      }
    }
  }
});

test("tree and logic layouts drop the frame after the second level and respect explicit styles",()=>{
  for(const layout of ["tree","logic"] as const){
    const map={...sampleMap(),layout};
    for(const workspace of workspaces){
      const child=map.topics["branch-0-child"],leaf=map.topics["branch-0-leaf"];
      const tinted=topicPaint(map,child,"right",workspace),plain=topicPaint(map,leaf,"right",workspace);
      assert.notEqual(tinted.fill,"transparent");
      assert.equal(plain.fill,"transparent");
      assert.equal(plain.strokeWidth,0);
      assert.equal(plain.underline,false);
      assert.equal(plain.textColor,tinted.textColor);
      const appearance={fill:"#1d2b43",stroke:"#51cdaa",strokeWidth:2,textColor:"#ffffff"};
      const {fill,stroke,strokeWidth,textColor}=topicPaint(map,{...leaf,appearance},"right",workspace);
      assert.deepEqual({fill,stroke,strokeWidth,textColor},appearance);
    }
  }
});

test("shared trunks use one stroke in each workspace with any branch palette",()=>{
  const layouts=["tree","org","bracket","grid","fishbone","timeline"] as const;
  for(const theme of MIND_THEMES){
    const sample={...sampleMap(),theme};
    const dated=withTopicDate(withTopicDate(sample,"root","2026-06-01")!,"branch-0","2026-06-12")!;
    const maps:MindMap[]=layouts.map(layout=>({...sample,layout}));
    maps.push({...dated,layout:"timeline"});
    for(const map of maps){
      const items=buildScene(board(map))[0].items;
      const lines=items.slice(0,items.findIndex(item=>item.kind==="box")).filter(item=>item.kind==="path");
      assert(lines.length>1,map.layout);
      assert.deepEqual(new Set(lines.map(line=>line.color)),new Set([canvasThemes.light.mutedInk]),map.layout);
      assert.deepEqual(new Set(lines.map(line=>line.darkColor)),new Set([canvasThemes.dark.mutedInk]),map.layout);
    }
  }
});

test("mixed layouts use the stroke of each scope",()=>{
  const source=sampleMap(),first=source.topics["branch-0"];
  const sample={...source,theme:"spectrum",topics:{...source.topics,
    [first.id]:{...first,childIds:[...first.childIds,"extra"]},
    extra:{id:"extra",text:"extra",childIds:[],collapsed:false},
  }};
  for(const [outer,inner] of [["bracket","right"],["right","bracket"]] as const){
    const map=withBranchLayout({...sample,layout:outer},"branch-0",inner)!;
    const paths=buildScene(board(map))[0].items.filter(item=>item.kind==="path");
    const braces=paths.filter(item=>item.segments?.length===6),branches=paths.filter(item=>item.segments?.length!==6);
    assert(braces.length>0);
    assert(braces.every(line=>line.color===canvasThemes.light.mutedInk&&line.darkColor===canvasThemes.dark.mutedInk));
    assert(new Set(branches.map(line=>line.color)).size>1);
    assert(branches.every(line=>line.color!==canvasThemes.light.mutedInk&&line.darkColor!==canvasThemes.dark.mutedInk));
  }
});

test("legacy mind map colors survive both themes and project round trips",()=>{
  const map=sampleMap(),topics={...map.topics};
  const overrides={
    "branch-0":{fill:"#1b2040"},
    "branch-1":{textColor:"#ffffff"},
    "branch-1-leaf":{textColor:"#0a101a"},
    "branch-2-leaf":{fill:"#734731",stroke:"#bd9376",textColor:"#f8dfc6",strokeWidth:2.5},
  };
  for(const [id,appearance] of Object.entries(overrides))topics[id]={...topics[id],appearance};
  const legacy=board({...map,topics}),vault=new AssetVault(),bytes=encodeProject(legacy,vault);
  const reopened=decodeProject(bytes).document,stored=reopened.objects[map.id];
  assert(stored.kind==="mindmap");
  for(const row of layoutMap(stored))for(const workspace of workspaces){
    const style=row.topic.appearance,paint=topicPaint(stored,row.topic,row,workspace);
    if(style?.fill)assert.equal(paint.fill,style.fill);
    if(style?.stroke)assert.equal(paint.stroke,style.stroke);
    if(style?.textColor)assert.equal(paint.textColor,style.textColor);
    if(style?.textColor&&!style.fill||style?.fill&&!style.textColor){
      assert(contrastRatio(paint.textColor,paint.fill==="transparent"?canvasThemes[workspace].bg:paint.fill)!>=4.5);
    }
  }
  const items=buildScene(reopened)[0].items;
  const deepFill=items.find(item=>item.kind==="box"&&item.fill===overrides["branch-2-leaf"].fill);
  assert(deepFill?.kind==="box"&&deepFill.underline&&deepFill.darkFill===undefined);
  assert.equal(encodeProject(reopened,vault),bytes);
});

import assert from "node:assert/strict";
import {test} from "node:test";
import {createPluginUpdateCheck,pluginUpdateInfo} from "../obsidian-plugin/src/plugin-update.ts";

const releases="https://github.com/lingy-Mg/MG-Canvas-Engine/releases";
function manifest(version="0.6.10",tag="v0.9.4"){
  const base=releases+"/download/"+tag+"/map-it-out-"+version;
  const archive=(suffix:string)=>({url:base+suffix+".zip",size:123,sha256:"a".repeat(64)});
  return {id:"map-it-out",version,minAppVersion:"1.8.0",tag,
    packages:{standard:archive(""),community:archive("-community")}};
}

test("Obsidian compares plugin versions numerically and uses the app tag only to locate the release",()=>{
  const result=pluginUpdateInfo(manifest("0.6.10","v0.2.52"),"0.6.9",min=>min==="1.8.0");
  assert.equal(result.release,releases+"/tag/v0.2.52");
  assert.match(result.message,/0\.6\.10/);
  assert.match(result.message,/data\.json/);
  for(const [version,expected] of [["0.6.10",/最新/],["0.7.0",/高于/],["1.0.0",/高于/]] as const){
    const status=pluginUpdateInfo(manifest(),version,()=>true);
    assert.equal(status.release,undefined);
    assert.match(status.message,expected);
  }
  const incompatible=pluginUpdateInfo(manifest(),"0.6.5",()=>false);
  assert.equal(incompatible.release,undefined);
  assert.match(incompatible.message,/Obsidian 1\.8\.0/);
});

test("Obsidian refuses invalid versions, tags, checksums or links in either desktop ZIP",()=>{
  const rejected=(data:unknown,current="0.6.5")=>{
    const result=pluginUpdateInfo(data,current,()=>true);
    assert.equal(result.release,undefined);
    assert.match(result.message,/格式有误/);
  };
  const valid=manifest();
  for(const bad of [null,[],{}, {...valid,id:"other"}, {...valid,packages:{standard:valid.packages.standard}},
    {...valid,tag:"1.0.0"}, {...valid,tag:"v1.0.0/../other"}, {...valid,tag:123}])rejected(bad);
  for(const v of ["", "0.0.0", "0.1", "1.0.0.0", "0.6.11-beta", "01.0.0", "0.6.11\n","9007199254740992.1.1"]){
    rejected(manifest(v));
    rejected(manifest("0.6.10","v"+v));
    rejected({...valid,minAppVersion:v});
    rejected(valid,v);
  }
  for(const kind of ["standard","community"] as const){
    const entry=valid.packages[kind];
    for(const bad of [{size:0},{size:0.1},{sha256:"a".repeat(63)},{sha256:"A".repeat(64)},
      {url:entry.url.replace("github.com","github.com.example.org")},{url:entry.url+"?redirect=1"},
      {url:entry.url.replace("0.6.10","0.6.11")},{url:entry.url.replace("v0.9.4","v0.9.5")},
      {url:entry.url.replace(".zip","-mobile-preview.zip")}]){
      rejected({...valid,packages:{...valid.packages,[kind]:{...entry,...bad}}});
    }
  }
});

test("Obsidian only checks the dedicated feed on demand, shares pending reads and allows a retry",async()=>{
  let calls=0;
  const check=createPluginUpdateCheck(async options=>{
    assert.deepEqual(options,{url:releases+"/latest/download/obsidian-latest.json",throw:false});
    calls++;
    if(calls===1)return {status:404,text:"not found"};
    if(calls===2)throw new Error("offline");
    if(calls===3)return {status:502,text:"unavailable"};
    if(calls===4)return {status:200,text:"<html>"};
    if(calls===5)return {status:200,text:" ".repeat(17000)+JSON.stringify(manifest())};
    return {status:200,text:JSON.stringify(manifest())};
  },()=>true);
  assert.equal(calls,0);
  const pending=check("0.6.5");
  assert.equal(pending,check("0.6.5"));
  assert.match((await pending).message,/暂未提供/);
  assert.equal(calls,1);
  for(const expected of [/网络/,/网络/,/格式有误/,/格式有误/]){
    const result=await check("0.6.5");
    assert.match(result.message,expected);
    assert.equal(result.release,undefined);
  }
  assert.equal((await check("0.6.5")).release,releases+"/tag/v0.9.4");
});

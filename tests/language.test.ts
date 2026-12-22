import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {english} from "../app/english.ts";
import {applyLanguage,language,optionLabel,subscribeLanguage,tr} from "../app/i18n.ts";
import {chooseLanguage,languageKey,readLanguage} from "../app/workspace-language.ts";
import {settingsFor,visibleSettings} from "../app/settings-catalog.ts";
import {orderedTools} from "../app/dock-preferences.ts";
import {Shortcuts} from "../app/shortcuts.ts";
import {chromeText} from "../app/chrome-text.ts";

test("only Simplified Chinese and English are accepted, including during a pending import",async t=>{
  let saved:string|null=null;
  const storage={
    getItem(key:string){assert.equal(key,languageKey);return saved;},
    setItem(key:string,value:string){assert.equal(key,languageKey);saved=value;}
  };
  const root={lang:"zh-CN"};
  Object.assign(globalThis,{window:{localStorage:storage},document:{documentElement:root}});
  let changes=0;
  const stop=subscribeLanguage(()=>{changes++;assert.equal(root.lang,language());});
  t.after(()=>{
    stop();
    applyLanguage(undefined);
    Reflect.deleteProperty(globalThis,"window");
    Reflect.deleteProperty(globalThis,"document");
  });
  assert.equal(readLanguage(),"zh-CN");
  saved="de";
  assert.equal(readLanguage(),"zh-CN");
  assert.equal(await chooseLanguage("fr" as never),false);
  assert.equal(saved,"de");
  const first=chooseLanguage("en");
  await chooseLanguage("zh-CN");
  assert.equal(await first,false);
  assert.equal(changes,0);
  assert.equal(saved,"zh-CN");
  await chooseLanguage("en");
  await chooseLanguage("en");
  assert.equal(changes,1);
  assert.equal(readLanguage(),"en");
  assert.equal(root.lang,"en");
  stop();
  Object.defineProperty(window,"localStorage",{get(){throw new Error("blocked");}});
  assert.equal(readLanguage(),"zh-CN");
  assert.equal(await chooseLanguage("zh-CN"),false);
  assert.equal(root.lang,"zh-CN");
  assert.equal(language(),"zh-CN");
  assert.equal(changes,1);
});

test("localized labels, shortcut bindings and settings indexes change only on a language switch",t=>{
  t.after(()=>applyLanguage(undefined));
  const before=orderedTools([]),catalog=settingsFor("web"),saved=chromeText.saved;
  assert.equal(tr("界面语言"),"界面语言");
  const bindings=new Shortcuts("web").withKeys("zen-mode",["F8"]).serialize();
  assert.equal(settingsFor("web"),catalog);
  applyLanguage(english);
  const after=orderedTools([]);
  assert.deepEqual(after.map(item=>item.id),before.map(item=>item.id));
  assert.equal(after.find(item=>item.id==="shapes")?.label,"Shapes");
  assert.equal(chromeText.saved,"Saved");
  assert.equal(optionLabel("constructor"),"constructor");
  assert.equal(new Shortcuts("web",false,bindings).lookup("F8"),"zen-mode");
  assert.notEqual(settingsFor("web"),catalog);
  for(const surface of ["windows","web","native","android"] as const){
    const pages=settingsFor(surface);
    for(const query of ["language","English","中文","界面语言"]){
      assert.ok(visibleSettings(pages,undefined,query).items.has("language"));
    }
    applyLanguage(english);
    assert.equal(settingsFor(surface),pages);
  }
  applyLanguage(undefined);
  assert.equal(chromeText.saved,saved);
  assert.deepEqual(orderedTools([]),before);
  assert.equal(settingsFor("web")[0].title,catalog[0].title);
});

test("every literal translated by the UI has English copy and the same placeholders",()=>{
  for(const file of readdirSync("app",{recursive:true,encoding:"utf8"})){
    if(!/\.tsx?$/.test(file)||file==="english.ts")continue;
    const source=readFileSync(join("app",file),"utf8");
    for(const [,literal] of source.matchAll(/\btr\(("(?:\\.|[^"\\])*")\)/g)){
      const key=JSON.parse(literal) as keyof typeof english;
      assert.ok(english[key]?.trim(),file+" missing translation for "+key);
    }
  }
  for(const [key,value] of Object.entries(english)){
    const slots=(s:string)=>(s.match(/\{\w+\}/g)??[]).sort();
    assert.deepEqual(slots(value),slots(key),key);
  }
});

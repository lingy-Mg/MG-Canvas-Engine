import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {english} from "../app/english.ts";
import {applyLanguage,chooseLanguage,language,optionLabel,subscribeLanguage,tr} from "../app/i18n.ts";
import {languageKey,readLanguage} from "../app/workspace-language.ts";
import {settingsFor,visibleSettings} from "../app/settings-catalog.ts";
import {orderedTools} from "../app/dock-preferences.ts";
import {Shortcuts} from "../app/shortcuts.ts";
import {cardHints,chromeText} from "../app/chrome-text.ts";

test("only Simplified Chinese and English are accepted and applied synchronously",t=>{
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
    applyLanguage("zh-CN");
    Reflect.deleteProperty(globalThis,"window");
    Reflect.deleteProperty(globalThis,"document");
  });
  assert.equal(readLanguage(),"zh-CN");
  Object.assign(window,{navigator:{language:"en-GB"}});
  assert.equal(readLanguage(),"en");
  saved="zh-CN";
  assert.equal(readLanguage(),"zh-CN");
  saved="de";
  assert.equal(readLanguage(),"zh-CN");
  assert.equal(chooseLanguage("fr" as never),false);
  assert.equal(saved,"de");
  assert.equal(chooseLanguage("zh-CN"),true);
  assert.equal(changes,0);
  assert.equal(saved,"zh-CN");
  chooseLanguage("en");
  chooseLanguage("en");
  assert.equal(changes,1);
  assert.equal(readLanguage(),"en");
  assert.equal(root.lang,"en");
  stop();
  Object.defineProperty(window,"localStorage",{get(){throw new Error("blocked");}});
  assert.equal(readLanguage(),"zh-CN");
  assert.equal(chooseLanguage("zh-CN"),false);
  assert.equal(root.lang,"zh-CN");
  assert.equal(language(),"zh-CN");
  assert.equal(changes,1);
});

test("localized labels, shortcut bindings and settings indexes change only on a language switch",t=>{
  t.after(()=>applyLanguage("zh-CN"));
  assert.equal(cardHints.sticky,"写点什么…");
  const before=orderedTools([]),catalog=settingsFor("web"),saved=chromeText.saved;
  assert.equal(tr("界面语言"),"界面语言");
  const bindings=new Shortcuts("web").withKeys("zen-mode",["F8"]).serialize();
  assert.equal(settingsFor("web"),catalog);
  applyLanguage("en");
  assert.equal(cardHints.sticky,"Write something…");
  assert.equal(cardHints.markdown,"Type or paste Markdown…");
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
    applyLanguage("en");
    assert.equal(settingsFor(surface),pages);
  }
  applyLanguage("zh-CN");
  assert.equal(chromeText.saved,saved);
  assert.equal(cardHints.markdown,"输入或粘贴 Markdown…");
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

test("the production compiler binds literals without interpreting user scripts or waiting for a catalog",async()=>{
  const {inlineLabels}=await import("../scripts/build-language.mjs");
  const source='import {tr} from "./i18n.ts";\nconst name=tr("界面语言"),example=\'tr("画板")\';';
  const compiled=inlineLabels(source,"example.ts");
  assert.ok(compiled.includes('(__uiEnglish?"Interface language":"界面语言")'));
  assert.ok(compiled.includes('example=\'tr("画板")\''));
  assert.doesNotMatch(compiled,/await|import\(/);
  assert.throws(()=>inlineLabels(source.replace('tr("界面语言")','tr(userInput)'),"example.ts"),/translated literal/);
  assert.throws(()=>inlineLabels(source.replace("界面语言","缺失的测试词条"),"example.ts"),/translated literal/);
});

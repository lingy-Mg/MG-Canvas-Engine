import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {canvasThemes,contrastRatio} from "../platform/theme.ts";

const css=readFileSync(new URL("../app/style.css",import.meta.url),"utf8");
function colors(selector:string):Record<string,string>{
  const block=css.split(selector+"{")[1]?.split("}")[0];
  assert.ok(block,selector);
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[a-f\d]{6})\s*;/gi)].map(([,name,value])=>[name,value]));
}

for(const theme of ["light","dark"] as const){
  test(theme+" workspace keeps the brand legible and matches canvas focus colors",()=>{
    const base=colors(":root");
    const palette=theme==="dark"?{...base,...colors(":root[data-workspace-theme=dark]")}:base;
    const readable=(fg:string,bg:string,minimum=4.5)=>{
      assert.ok((contrastRatio(palette[fg],palette[bg])??0)>=minimum,theme+" "+fg+" on "+bg);
    };
    assert.equal(palette.brand,"#ff6000");
    assert.equal(palette.canvas,canvasThemes[theme].bg);
    assert.equal(palette.focus,canvasThemes[theme].accent);
    readable("on-brand","brand");
    readable("on-brand","brand-hover");
    readable("accent-ink","soft");
    readable("muted","soft");
    for(const bg of ["surface","well","canvas","hover"]){
      for(const fg of ["text","head","muted","secondary","danger","accent-ink"])readable(fg,bg);
      readable("focus",bg,3);
    }
  });
}

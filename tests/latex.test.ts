import {afterEach,test} from "node:test";
import assert from "node:assert/strict";
import {bindLatex,defaultLatex,packageNames,parseLatexSettings,selectPackages} from "../app/latex.ts";
import {WorkspaceUI} from "../app/react/workspace-ui.ts";
import {cardLayout,newCard} from "../features/card-content.ts";
import {formulasActive,setTypesetter,typesetFormula,type Typesetter} from "../platform/formulas.ts";
import {loadTypesetter,type TexPackage} from "../platform/latex.ts";
import {SceneProjection} from "../scene/projector.ts";
import type {BoardDocument} from "../core/document.ts";

const samples:Record<TexPackage,string>={
  ams:String.raw`\begin{aligned}a&=1\\b&=2\end{aligned}`,
  mhchem:String.raw`\ce{CH3COOH + H2O <=> CH3COO- + H3O+}`,
  cancel:String.raw`\frac{\cancel{x}y}{\cancel{x}z}`,
  physics:String.raw`\vectorarrow{v}=\dv{\vb{r}}{t}`,
  mathtools:String.raw`a\coloneqq b`,
  boldsymbol:String.raw`\boldsymbol{\alpha}`,
  braket:String.raw`\braket{a|b}`,
  units:String.raw`\units[10]{m}`,
  gensymb:String.raw`90\degree`,
  upgreek:String.raw`\upalpha+\uppi`,
  extpfeil:String.raw`\xlongequal{f}`,
  centernot:String.raw`\centernot\rightarrow`,
  amscd:String.raw`\begin{CD}A@>f>>B\\@VgVV@VVhV\\C@>>k>D\end{CD}`,
  cases:String.raw`\begin{numcases}{f(x)=}x&if positive\\0&otherwise\end{numcases}`,
  empheq:String.raw`\begin{empheq}[left=\empheqlbrace]{align}a&=1\\b&=2\end{empheq}`,
  bussproofs:String.raw`\begin{prooftree}\AxiomC{A}\UnaryInfC{B}\end{prooftree}`,
  color:String.raw`\textcolor{red}{x}`,
  colortbl:String.raw`\begin{array}{cc}\rowcolor{red}x&y\end{array}`,
  bbox:String.raw`\bbox[5px,border:1px solid red]{x+y}`,
  enclose:String.raw`\enclose{circle}{x}`,
  bbm:String.raw`\mathbbm{1}`,
  bboldx:String.raw`\bbGamma`,
  dsfont:String.raw`\mathds{1}`,
  unicode:String.raw`\unicode{x2605}`,
  textcomp:String.raw`\textdegree`,
  textmacros:String.raw`\text{A \textbf{B}}`,
  verb:String.raw`\verb|a_b|`,
  newcommand:String.raw`\newcommand{\R}{\mathbb{R}}\R`,
  begingroup:String.raw`\begingroup x\endgroup`,
};
afterEach(()=>setTypesetter());

test("LaTeX starts off, filters saved packages, and respects package prerequisites",()=>{
  assert.deepEqual(defaultLatex,{enabled:false,packages:["ams"]});
  for(const raw of [null,"","{","null",'{"enabled":"true","packages":[]}','{"enabled":true}'])
    assert.deepEqual(parseLatexSettings(raw),defaultLatex);
  const selected=parseLatexSettings('{"enabled":true,"packages":["ams","ams","html","require","__proto__","mhchem",1]}');
  assert.deepEqual(selected,{enabled:true,packages:["ams","mhchem"]});
  assert.deepEqual(selectPackages(selected.packages,"ams",false),["mhchem"]);
  assert.deepEqual(parseLatexSettings('{"enabled":false,"packages":[]}'),{enabled:false,packages:[]});
  assert.deepEqual(selectPackages([],"begingroup",true),["newcommand","begingroup"]);
  assert.deepEqual(selectPackages(["ams","empheq"],"ams",false),[]);
});

test("disabled workspaces do not load anything; stale imports, failures and retries stay local",async()=>{
  const ui=new WorkspaceUI(),pending:ReturnType<typeof Promise.withResolvers<Typesetter>>[]=[];
  const renderer=await loadTypesetter([]);
  let refreshes=0;
  const stop=bindLatex(ui,()=>refreshes++,()=>{
    const next=Promise.withResolvers<Typesetter>();pending.push(next);return next.promise;
  });
  assert.equal(pending.length,0);
  assert.equal(typesetFormula("x",true),null);
  ui.latex.set({enabled:true,packages:[]});
  ui.latex.set(defaultLatex);
  pending[0].resolve(renderer);await Promise.resolve();
  assert.equal(formulasActive(),false);assert.equal(refreshes,1);
  ui.latex.set({enabled:true,packages:["ams"]});
  ui.latex.set({enabled:true,packages:["cancel"]});
  pending[2].reject(Error("unavailable"));await Promise.resolve();
  pending[1].resolve(renderer);await Promise.resolve();
  assert.equal(ui.latexStatus.read(),"failed");assert(!formulasActive());
  ui.latex.set({...ui.latex.read()});
  pending[3].resolve(renderer);await Promise.resolve();
  assert.equal(ui.latexStatus.read(),"ready");assert(formulasActive());
  ui.latex.set({enabled:true,packages:["physics"]});
  stop();pending[4].resolve(renderer);await Promise.resolve();
  assert(!formulasActive());
});

test("each optional package works individually and in combination, and can be disabled again",async()=>{
  assert.deepEqual(Object.keys(samples),packageNames);
  const base=await loadTypesetter([]);
  for(const name of packageNames){
    const render=await loadTypesetter(selectPackages([],name,true));
    const result=render(samples[name],true);
    assert(result.shapes.length>0,name);
    if(name==="textmacros")assert(result.shapes.length<base(samples[name],true).shapes.length);
    else assert.throws(()=>base(samples[name],true),name);
  }
  setTypesetter(await loadTypesetter(packageNames));
  for(const name of packageNames)assert(typesetFormula(samples[name],true),name);
  for(const tex of ["\\ce{CaSO4}","\\ce{SO4^2-}",samples.mhchem])
    assert(typesetFormula(tex,true)!.shapes.every(s=>"d" in s),"offline chemical paths including equilibrium arrow");
  assert.equal(typesetFormula(samples.cancel,true)!.shapes.filter(s=>"stroke" in s&&s.stroke).length,2);
  assert(typesetFormula("\\cancelto{0}{x}",false)!.shapes.some(shape=>shape.rotation));
  assert(typesetFormula(samples.color,true)!.shapes.some(s=>s.color==="red"));
  assert(typesetFormula(samples.extpfeil,true)!.shapes.some(s=>s.clip));
  for(const tex of ["\\R","\\require{html}","\\href{https://example.org}{x}","\\textcolor{url(x)}{x}","x".repeat(4097)])
    assert.equal(typesetFormula(tex,true),null,tex.slice(0,60));
  setTypesetter(await loadTypesetter(["ams"]));
  assert(typesetFormula(samples.ams,true));
  for(const name of ["mhchem","cancel","physics","newcommand","color"] as const)assert.equal(typesetFormula(samples[name],true),null);
  assert.equal(typesetFormula("\\div",true)!.shapes.length,1);
});

test("changing packages refreshes existing and prepared Markdown without changing stored objects",async()=>{
  const label=["$x$",...["ams","mhchem","cancel","physics"].map(name=>"$$"+samples[name as TexPackage]+"$$")].join("\n");
  const card={...newCard("markdown",{x:0,y:0},label),height:100};
  const sticky=newCard("sticky",{x:0,y:0},label);
  const text=newCard("markdown",{x:0,y:0},"No formulas here");
  const doc:BoardDocument={id:"board",schemaVersion:5,theme:"paper",assets:{},
    objects:{[card.id]:card,[sticky.id]:sticky,[text.id]:text},order:[card.id,sticky.id,text.id]};
  const original=JSON.stringify(doc),projector=new SceneProjection(doc),plain=cardLayout(card);
  const note=projector.group(sticky.id),untouched=projector.group(text.id);
  const count=()=>{
    const item=projector.group(card.id)!.items.find(item=>item.kind==="cardText")!;
    assert(item.box.height>=item.layout.height);
    return item.layout.glyphs.filter(g=>g.formula).length;
  };
  assert.equal(count(),0);
  const prepared=await SceneProjection.prepare(doc,async()=>{});
  setTypesetter(await loadTypesetter(["ams"]));projector.refreshMarkdown();
  assert.notEqual(plain,cardLayout(card));assert.equal(count(),2);assert.equal(note,projector.group(sticky.id));
  assert.equal(untouched,projector.group(text.id));
  setTypesetter(await loadTypesetter(["ams","mhchem","cancel","physics"]));
  projector.usePrepared(prepared,doc);assert.equal(count(),5);
  setTypesetter();projector.refreshMarkdown();
  assert.equal(count(),0);assert.deepEqual(cardLayout(card),plain);
  assert.equal(JSON.stringify(doc),original);
});

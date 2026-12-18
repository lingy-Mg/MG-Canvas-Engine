import {createTypesetter,type FormulaFont} from "./mathjax.ts";

// Only explicitly selected TeX packages are passed to each parser. Some
// configurations import helper code from another package without enabling it.
const extensions={
  ams:()=>import("@mathjax/src/js/input/tex/ams/AmsConfiguration.js"),
  mhchem:()=>import("@mathjax/src/js/input/tex/mhchem/MhchemConfiguration.js"),
  cancel:()=>import("@mathjax/src/js/input/tex/cancel/CancelConfiguration.js"),
  physics:()=>import("@mathjax/src/js/input/tex/physics/PhysicsConfiguration.js"),
  mathtools:()=>import("@mathjax/src/js/input/tex/mathtools/MathtoolsConfiguration.js"),
  boldsymbol:()=>import("@mathjax/src/js/input/tex/boldsymbol/BoldsymbolConfiguration.js"),
  braket:()=>import("@mathjax/src/js/input/tex/braket/BraketConfiguration.js"),
  units:()=>import("@mathjax/src/js/input/tex/units/UnitsConfiguration.js"),
  gensymb:()=>import("@mathjax/src/js/input/tex/gensymb/GensymbConfiguration.js"),
  upgreek:()=>import("@mathjax/src/js/input/tex/upgreek/UpgreekConfiguration.js"),
  extpfeil:()=>import("@mathjax/src/js/input/tex/extpfeil/ExtpfeilConfiguration.js"),
  centernot:()=>import("@mathjax/src/js/input/tex/centernot/CenternotConfiguration.js"),
  amscd:()=>import("@mathjax/src/js/input/tex/amscd/AmsCdConfiguration.js"),
  cases:()=>import("@mathjax/src/js/input/tex/cases/CasesConfiguration.js"),
  empheq:()=>import("@mathjax/src/js/input/tex/empheq/EmpheqConfiguration.js"),
  bussproofs:()=>import("@mathjax/src/js/input/tex/bussproofs/BussproofsConfiguration.js"),
  color:()=>import("@mathjax/src/js/input/tex/color/ColorConfiguration.js"),
  colortbl:()=>import("@mathjax/src/js/input/tex/colortbl/ColortblConfiguration.js"),
  bbox:()=>import("@mathjax/src/js/input/tex/bbox/BboxConfiguration.js"),
  enclose:()=>import("@mathjax/src/js/input/tex/enclose/EncloseConfiguration.js"),
  bbm:()=>import("@mathjax/src/js/input/tex/bbm/BbmConfiguration.js"),
  bboldx:()=>import("@mathjax/src/js/input/tex/bboldx/BboldxConfiguration.js"),
  dsfont:()=>import("@mathjax/src/js/input/tex/dsfont/DsfontConfiguration.js"),
  unicode:()=>import("@mathjax/src/js/input/tex/unicode/UnicodeConfiguration.js"),
  textcomp:()=>import("@mathjax/src/js/input/tex/textcomp/TextcompConfiguration.js"),
  textmacros:()=>import("@mathjax/src/js/input/tex/textmacros/TextMacrosConfiguration.js"),
  verb:()=>import("@mathjax/src/js/input/tex/verb/VerbConfiguration.js"),
  newcommand:()=>import("@mathjax/src/js/input/tex/newcommand/NewcommandConfiguration.js"),
  begingroup:()=>import("@mathjax/src/js/input/tex/begingroup/BegingroupConfiguration.js"),
};
export type TexPackage=keyof typeof extensions;

export async function loadTypesetter(selected:readonly TexPackage[]){
  const packages=(Object.keys(extensions) as TexPackage[]).filter(name=>selected.includes(name));
  const fonts:FormulaFont[]=[];
  // Colortbl needs Color's parser configuration even with its commands off.
  if(packages.includes("colortbl"))await extensions.color();
  await Promise.all(packages.map(name=>extensions[name]()));
  if(packages.includes("mhchem"))fonts.push((await import("@mathjax/mathjax-mhchem-font-extension/js/svg.js")).MathJaxMhchemFontExtension);
  if(packages.includes("bbm"))fonts.push((await import("@mathjax/mathjax-bbm-font-extension/js/svg.js")).MathJaxBbmFontExtension);
  if(packages.includes("bboldx"))fonts.push((await import("@mathjax/mathjax-bboldx-font-extension/js/svg.js")).MathJaxBboldxFontExtension);
  if(packages.includes("dsfont"))fonts.push((await import("@mathjax/mathjax-dsfont-font-extension/js/svg.js")).MathJaxDsfontFontExtension);
  if(packages.includes("verb"))await import("@mathjax/mathjax-newcm-font/js/svg/dynamic/monospace.js");
  return createTypesetter(packages,fonts);
}

import {language,tr} from "./i18n.ts";

// Examples stay together when the sheet wraps on a phone. Symbols are shared
// by both languages so the examples can be used in the same saved board.
export function calculatorReference(en:boolean){
  return [
    {title:en?"Expressions":"常用写法",example:en?"# Comment":"# 注释",rows:[
      [en?"Variables":"变量与引用","r = 3","2r + 1","Ans ÷ r"],
      [en?"Operators":"基本运算","+","−","×","÷","/","( )","%","‰","!","17 mod 5"],
      [en?"Products":"乘法","2*3","2x3","2X3","2(3 + 4)",en?"area = πr²":"面积 = πr²"],
      [en?"Powers":"乘方与根","2^3","2**3","2³","2⁻³","√9","∛8"],
      [en?"Constants":"常数","π (pi)","e","c₀ (c0)","g₀ (g0)"],
      [en?"Numbers":"数字与金额","1,200.50","2.99e8","1.5万","¥50 × 85%"],
      [en?"Yuan totals":"金额合计","200 元 + 3000 + 2000","sum(¥50, 30)"],
      [en?"Square the number":"数值平方","200² 元","¥200²"],
      [en?"Dates":"日期与时长","2026-12-25 + 7d","1h30min"],
    ]},
    {title:en?"Functions":"函数",example:"round(1.235, 2)",rows:[
      [en?"Numbers":"数值处理","abs","ceil","floor","round","mod"],
      [en?"Powers":"幂与根","pow","sqrt","cbrt","hypot"],
      [en?"Logs":"指数与对数","exp","ln","log","lg","log2","log10"],
      [en?"Trig":"三角函数","sin","cos","tan","asin","acos","atan"],
      [en?"Totals":"求和与平均","sum","avg","mean","=SUM(1,2,3)"],
      [en?"Statistics":"统计量","min","max","median","std","stdev"],
      [en?"Bases":"进制","bin","oct","dec","hex","0b11","0o7","0xFF"],
    ]},
    {title:en?"Units":"单位",example:en?"36 km/h to m/s":"36 km/h 转 m/s",rows:[
      [en?"Length":"长度","mm","cm","m","km","in","ft","mi"],
      [en?"Area":"面积","mm²","cm²","m²","km²","in²","ft²","mi²"],
      [en?"Volume":"体积与容积","mm³","cm³","m³","km³","in³","ft³","mi³","L","mL"],
      [en?"Mass":"质量","mg","g","kg","t","斤","两"],
      [en?"Time":"时长","ms","s","min","h","d","周"],
      [en?"Motion":"速度与加速度","m/s","km/h","m/s²"],
      [en?"Angle / temp":"角度与温度","°","rad","K","°C","°F"],
      [en?"Science":"物理与化学","N","Pa","Hz","mol","mmol","kg·m/s²"],
      [en?"Electrical":"电学与能量","A","V","Ω","J","W","kW","kWh"],
      [en?"Storage":"数据容量","B","KB","MB","GB","TB","KiB","MiB","GiB","TiB"],
      [en?"Currency":"人民币","元","千元","万元","亿元","CNY"],
    ]},
  ];
}

export function showCalculatorReference(group:HTMLElement){
  const dialog=document.createElement("dialog"),sheet=document.createElement("div");
  dialog.className="calc-reference";
  const header=document.createElement("header"),title=document.createElement("h2"),hint=document.createElement("span");
  title.textContent=tr("语法与单位速查");
  dialog.setAttribute("aria-label",title.textContent);
  hint.textContent=tr("点外部收起");
  header.append(title,hint);sheet.append(header);
  for(const {title,example,rows} of calculatorReference(language()==="en")){
    const section=document.createElement("section"),heading=document.createElement("h3");
    const sample=document.createElement("code"),table=document.createElement("dl");
    sample.textContent=example;
    heading.append(title,sample);
    for(const [label,...entries] of rows){
      const term=document.createElement("dt"),values=document.createElement("dd");
      term.textContent=label;
      for(const value of entries){
        const code=document.createElement("code");
        code.textContent=value;
        values.append(" ",code);
      }
      table.append(term,values);
    }
    section.append(heading,table);sheet.append(section);
  }
  // A modal in the card stays inside the edit boundary but ignores canvas zoom.
  dialog.append(sheet);group.append(dialog);
  const editor=group.closest(".card-editor"),input=document.activeElement;
  // Native focus restoration can lose the selection after a click in the sheet or on its backdrop.
  if((input instanceof HTMLTextAreaElement||input instanceof HTMLInputElement)&&editor?.contains(input)){
    const {selectionStart,selectionEnd,selectionDirection,scrollTop,scrollLeft,value}=input;
    dialog.addEventListener("close",()=>{
      if(document.activeElement!==input||input.value!==value)return;
      input.setSelectionRange(selectionStart,selectionEnd,selectionDirection??"none");
      input.scrollTop=scrollTop;input.scrollLeft=scrollLeft;
    },{once:true});
  }
  dialog.addEventListener("keydown",event=>event.stopPropagation());
  dialog.addEventListener("click",event=>{if(event.target===dialog)dialog.close();});
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  dialog.showModal();
  const card=editor?.getBoundingClientRect();
  const anchor=group.getBoundingClientRect(),width=dialog.offsetWidth;
  const right=(card?.right??anchor.right)+12;
  const left=card?card.left-width-12:-1;
  const x=right+width<=innerWidth-12?right:left>=12?left:anchor.right-width;
  dialog.style.setProperty("--reference-left",Math.round(x)+"px");
}

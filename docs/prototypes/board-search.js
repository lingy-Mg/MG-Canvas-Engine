"use strict";
const $=s=>document.querySelector(s);
const panel=$("#panel"),stage=$("#stage"),board=$("#board"),input=$("#query"),results=$("#results"),filter=$("#type");
const compact=()=>panel.classList.contains("compact");
const narrow=matchMedia("(max-width:760px)"),touch=matchMedia("(pointer:coarse)");
const entries=[];
const graphemes=new Intl.Segmenter("zh",{granularity:"grapheme"});
const kinds={map:"脑图",flow:"流程节点",date:"日历",chart:"甘特图",note:"便签",file:"附件",text:"文字",doc:"文档",table:"表格"};
const samples={
  winter:{name:"冬日书市",examples:["主视觉定稿","现场搭建 周然","志愿者培训","林溪"],draw:drawWinter,w:860,h:624},
  booking:{name:"会议室预约",examples:["复核","现场 复核","保留折叠","CAFÉ"],draw:drawBooking},
  materials:{name:"书市交接",examples:["书券","发放书券","备用书券","领用清单 书券"],draw:drawMaterials},
  hall:{name:"展位巡检",examples:["待复核","展位","东馆 待复核","F24"],draw:drawHall}
};
function add(parent,tag,cls,text=""){
  const el=document.createElement(tag);
  el.className=cls;
  el.textContent=text;
  parent.append(el);
  return el;
}
function icon(parent,name){
  const ns="http://www.w3.org/2000/svg";
  const el=document.createElementNS(ns,"svg"),use=document.createElementNS(ns,"use");
  use.setAttribute("href","#"+name);
  el.setAttribute("class",name);
  el.setAttribute("aria-hidden","true");
  el.append(use);
  parent.append(el);
}

function register(el,data){
  entries.push({el,path:"",extra:[],...data});
}
function drawWinter(board,register){
  board.append($("#winter").content.cloneNode(true));
  function record(el,kind,title,context,task={},path=""){
    const date=n=>n?"2026-12-"+String(n).padStart(2,"0"):"";
    const extra=[task.owner,date(task.start),date(task.end)].filter(Boolean);
    register(el,{kind,title,path,context,extra,linked:task.linked});
  }
  // A small offline extract of Task-Links.mgcanvas. The purple flow node has no binding.
  const tasks=[
    {name:"场地确认",owner:"嘉宁",start:8,end:9,linked:true},
    {name:"嘉宾邀请",owner:"程欢",start:10,end:14},
    {name:"主视觉定稿",owner:"林溪",start:15,end:17,linked:true},
    {name:"物料印刷",owner:"周然",start:18,end:21,linked:true},
    {name:"现场搭建",owner:"周然",start:22,end:24,linked:true},
    {name:"开幕分享会",owner:"嘉宁",start:25,linked:true}
  ];
  const branches=[["筹备","#dceafe","#4775b7"],["视觉","#dcf6ed","#25846f"],["活动日","#f0e6fc","#9168bc"]];
  record($(".root"),"map","冬日书市","脑图 · 中心主题");
  branches.forEach(([name,fill,color],i)=>{
    const y=53+i*94,path=document.createElementNS("http://www.w3.org/2000/svg","path");
    path.setAttribute("stroke",color);
    path.setAttribute("d","M142 147C172 147 164 "+y+" 191 "+y+"m92 0c26 0 22-22 52-22m-52 22c26 0 22 22 52 22");
    $("#branches").append(path);
    const branch=add(board,"div","node branch",name);
    branch.style.cssText="background:"+fill+";top:"+(y-18)+"px";
    record(branch,"map",name,"脑图 · 冬日书市",{},"冬日书市");
    for(let j=0;j<2;j++){
      const task=tasks[2*i+j],trail="冬日书市 › "+name;
      const leaf=add(board,"div","node leaf",task.name);
      leaf.style.top=(y-40+j*44)+"px";
      record(leaf,"map",task.name,"脑图 · "+trail,task.linked?task:{},trail);
    }
  });
  tasks.slice(2,5).forEach((task,i)=>{
    const node=add(board,"div","node flow",task.name);
    node.style.cssText="top:"+(40+i*94)+"px;background:"+branches[i][1]+";border-color:"+branches[i][2];
    record(node,"flow",task.name,"流程节点 · "+(i===2?"独立任务":"已绑定"),i===2?{}:task);
  });
  record($("#gantt h3"),"chart","冬日书市 · 筹备进度","甘特图标题");
  tasks.forEach((task,i)=>{
    const row=add($("#gantt"),"div","line",task.name);
    add(row,"small","",task.owner);
    const bar=add(add(row,"div","track"),"i","");
    bar.style.marginLeft=(task.start-7)*100/21+"%";
    bar.style.width=((task.end||task.start)-task.start+1)*100/21+"%";
    if(!i)bar.style.background="#72bda9";
    record(row,"chart",task.name,"甘特图 · 第 "+(i+1)+" 行",task);
  });
  const agenda=[{start:3,name:"场地踏勘"},{start:12,name:"志愿者培训"},{start:27,name:"项目复盘"}];
  for(const task of [...agenda,...tasks.filter(t=>t.linked)].sort((a,b)=>a.start-b.start)){
    const row=add($("#month"),"div","line");
    add(row,"span","day",task.start+" 日");
    add(row,"span","",task.name);
    add(row,"small","",task.owner);
    record(row,"date",task.name,"日历 · 12 月 "+task.start+" 日",task);
  }
}
function drawHall(board,register){
  board.classList.add("hall");
  add(board,"h3","","春季书展 · 展位巡检");
  const states=["已通过","待复核","待补件"],styles=["passed","pending","missing"];
  const legend=add(board,"div","legend");
  states.forEach((name,i)=>add(legend,"span",styles[i],name));
  ["东馆 · 人文","东馆 · 社科","南馆 · 童书","南馆 · 科普","西馆 · 生活","西馆 · 艺术"].forEach((area,i)=>{
    const zone=add(board,"div","zone"),letter="ABCDEF"[i];
    zone.style.left=(12+i%3*297)+"px";
    zone.style.top=(52+Math.floor(i/3)*275)+"px";
    const name=letter+" 区　"+area;
    const heading=add(zone,"h4","",name);
    register(heading,{kind:"text",title:name});
    const grid=add(zone,"div","stands");
    let count=0;
    for(let n=1;n<=24;n++){
      const number=letter+String(n).padStart(2,"0"),code=(n*5+i)%12;
      const state=code<3?1:code===9?2:0;
      if(state===1)count++;
      const cell=add(grid,"div","stand "+styles[state],number);
      cell.title=number+" 展位 · "+states[state];
      register(cell,{kind:"flow",title:cell.title,path:name,stand:true});
    }
    add(heading,"small","",count+" 处待复核");
  });
}

let sample,terms=[],hits=[],cursor=-1,prior,back,selected,view,composing=false,ended=-Infinity,drag;
let savedScroll=0,previewOrigin;
const norm=s=>s.normalize("NFC").toLowerCase();
const hasTerm=s=>terms.some(t=>norm(s).includes(t));
const active=()=>hits[cursor];
const canSelect=item=>item&&!item.locked&&item.kind!=="chart"&&item.kind!=="date";
const label=item=>item.context||[kinds[item.kind],item.path].filter(Boolean).join(" · ");
function matches(item){
  const fields=[item.title,...item.extra].map(norm),path=norm(item.path);
  return terms.some(t=>fields.some(s=>s.includes(t)))&&terms.every(t=>path.includes(t)||fields.some(s=>s.includes(t)));
}
// Original grapheme boundaries survive NFC, including the decomposed accent in the booking sample.
function spans(text){
  const parts=graphemes.segment(text);
  let s="";
  const indices=[];
  for(const {segment,index} of parts){
    const value=norm(segment);
    for(let i=0;i<value.length;i++)indices.push([index,index+segment.length]);
    s+=value;
  }
  const ranges=[];
  for(const t of terms){
    for(let at=s.indexOf(t);at>=0;at=s.indexOf(t,at+t.length))ranges.push([indices[at][0],indices[at+t.length-1][1]]);
  }
  const merged=[];
  for(const [a,b] of ranges.sort((p,q)=>p[0]-q[0])){
    const prev=merged.at(-1);
    if(prev&&prev[1]>a)prev[1]=Math.max(prev[1],b);
    else merged.push([a,b]);
  }
  return merged;
}
function highlight(parent,text){
  let from=0;
  for(const [a,b] of spans(text)){
    parent.append(text.slice(from,a));
    add(parent,"mark","",text.slice(a,b));
    from=b;
  }
  parent.append(text.slice(from));
}
function describe(item){
  const extra=item.extra.filter(hasTerm);
  const title=extra.length?extra.join(" · ")+" · "+item.title:item.title;
  const context=label(item);
  const count=terms.length===1?spans(item.title).length:0;
  const badge=item.locked?"已锁定":item.fold?"已折叠":count>1?count+" 次":"";
  return {title,context,badge};
}
function fillCopy(container,item){
  const {title,context,badge}=describe(item);
  container.replaceChildren();
  const first=add(container,"strong","");
  highlight(first,title);
  if(item.ordinal)add(first,"span","ordinal","同名 "+item.ordinal);
  highlight(add(container,"small",""),context);
  return [title,item.ordinal,context,badge,item.linked&&item.kind!=="flow"?"已绑定":""].filter(Boolean).join("，");
}
function buildRow(item,i){
  const row=add(results,"button","result");
  row.dataset.kind=item.kind;
  if(item.fold)row.dataset.fold=item.fold;
  icon(add(row,"span","kind"),item.kind);
  row.title=fillCopy(add(row,"span","copy"),item);
  row.setAttribute("aria-label",row.title);
  const {badge}=describe(item);
  if(badge)add(row,"span","badge",badge);
  else if(item.linked)icon(row,"link");
  row.onclick=()=>preview(i,narrow.matches);
}
function emptyState(total){
  const box=add(results,"div","empty");
  if(!terms.length){
    add(box,"small","","在「"+sample.name+"」里试试");
    for(const word of sample.examples)add(box,"button","",word).onclick=()=>{input.value=word;search();input.focus();};
  }else if(total){
    add(box,"strong","","在「"+kinds[filter.value]+"」里没有找到");
    add(box,"button","","查看全部 "+total+" 处").onclick=()=>{filter.value="";search();};
  }else{
    add(box,"strong","","当前画板中没有找到");
    add(box,"small","","试试更短的关键词，或去掉一个条件。");
    add(box,"button","","重新输入").onclick=()=>$("#clear").click();
  }
}

// All coordinates in view are CSS pixels. A search result count never resizes the board.
function room(){
  const w=stage.clientWidth,h=stage.clientHeight;
  const tools=$(".tools"),top=tools.offsetHeight?tools.offsetTop+tools.offsetHeight+10:8;
  const right=panel.hidden||narrow.matches?w-12:panel.offsetLeft-12;
  const bottom=!panel.hidden&&narrow.matches?panel.offsetTop-8:!$("#returnBar").hidden?$("#returnBar").offsetTop-10:h-12;
  return {left:12,right,top,bottom,w:right-12,h:bottom-top,cx:(12+right)/2,cy:(top+bottom)/2};
}
function fit(){
  const b=room(),w=board.offsetWidth,h=board.offsetHeight;
  const z=Math.max(.06,Math.min(1.28,(b.w-20)/w,(b.h-16)/h));
  return {x:b.cx-w*z/2,y:b.cy-h*z/2,z};
}
function relative(el){
  const r=el.getBoundingClientRect(),root=stage.getBoundingClientRect();
  return {x:r.left-root.left,y:r.top-root.top,w:r.width,h:r.height};
}
function place(){
  board.style.transform="translate("+view.x+"px,"+view.y+"px) scale("+view.z+")";
  $("#scale").textContent=Math.round(view.z*100)+"%";
  paintMarks();
}
function reveal(item){
  const r=relative(item.el),b=room();
  if(!r.w||!r.h)return;
  const x=(r.x+r.w/2-view.x)/view.z,y=(r.y+r.h/2-view.y)/view.z;
  const visible=r.x>=b.left+8&&r.x+r.w<=b.right-8&&r.y>=b.top+18&&r.y+r.h<=b.bottom-8;
  if(visible&&view.z>=.9)return;
  const focusWidth=item.kind==="chart"?Math.min(270,r.w/view.z):r.w/view.z;
  const z=Math.max(.2,Math.min(Math.max(view.z,1.12),(b.w-28)/focusWidth,(b.h-26)/(r.h/view.z)));
  const dx=item.kind==="chart"&&r.w/view.z*z>b.w-24?(r.w/view.z-focusWidth)/2:0;
  view={x:b.cx-(x-dx)*z,y:b.cy-y*z,z};
}
function pin(x,y,text,cls=""){
  const tag=add($("#marks"),"span","pin "+cls,text);
  tag.style.left=Math.max(4,Math.min(stage.clientWidth-tag.offsetWidth-4,x))+"px";
  tag.style.top=Math.max(2,y)+"px";
}
function outline(item,state){
  const selectedCard=state==="chosen"&&item.el.closest(".paper,.memo");
  const r=relative(selectedCard||item.el);
  if(!r.w||!r.h||r.x+r.w<0||r.y+r.h<0||r.x>stage.clientWidth||r.y>stage.clientHeight)return;
  const p=item.stand?2:state?4:2,el=add($("#marks"),"div","outline "+state);
  el.style.cssText="left:"+(r.x-p)+"px;top:"+(r.y-p)+"px;width:"+(r.w+p*2)+"px;height:"+(r.h+p*2)+"px";
  if(state==="chosen"){
    for(const x of [0,100])for(const y of [0,100]){
      add(el,"span","handle").style.cssText="left:calc("+x+"% - 4px);top:calc("+y+"% - 4px)";
    }
  }
  // Rows and paragraphs may have another readable cell or line on every side.
  if(state==="active"&&!item.stand&&["flow","map"].includes(item.kind)){
    const more=item.extra.filter(hasTerm);
    if(item.fold&&r.x>48)pin(r.x-44,r.y+r.h/2-11,String(cursor+1));
    else pin(r.x-4,r.y-26,[cursor+1,...more].join(" · "));
  }
}
function paintMarks(){
  $("#marks").replaceChildren();
  board.querySelector(".inspecting")?.classList.remove("inspecting");
  if(panel.hidden){
    if(selected&&(back||canSelect(selected)))outline(selected,canSelect(selected)?"chosen":"activeView");
    return;
  }
  if(active()){
    if(active().stand)active().el.classList.add("inspecting");
    outline(active(),"active");
    return;
  }
  if(hits.length<=10)for(const item of hits){
    if(view.z<.65||!CSS.highlights||!hasTerm(item.el.textContent))outline(item,"");
  }
  for(const fold of ["现场","其他"]){
    const count=hits.filter(item=>item.fold===fold).length;
    if(count&&board.dataset.reveal!==fold){
      const hint=board.querySelector(fold==="现场"?".fold-hint":".other-hint");
      const r=relative(hint);
      pin(r.x+r.w+5,r.y+r.h/2-11,count+" 处","count");
    }
  }
}

// Highlight text across adjacent text nodes inside each single result (e.g. bold Markdown).
function lightMatches(){
  if(CSS.highlights)CSS.highlights.delete("found");
  for(const el of board.querySelectorAll(".hit"))el.classList.remove("hit");
  const ranges=[];
  for(const item of hits){
    if(item.stand){item.el.classList.add("hit");continue;}
    if(!CSS.highlights)continue;
    const walker=document.createTreeWalker(item.el,NodeFilter.SHOW_TEXT);
    let at=0;
    const nodes=[];
    while(walker.nextNode()){
      const node=walker.currentNode;
      nodes.push({node,start:at,end:at+node.length});
      at+=node.length;
    }
    for(const [a,b] of spans(item.el.textContent)){
      const first=nodes.find(n=>n.end>a),last=nodes.find(n=>n.end>=b);
      const range=new Range();
      range.setStart(first.node,a-first.start);
      range.setEnd(last.node,b-last.start);
      ranges.push(range);
    }
  }
  if(CSS.highlights&&ranges.length)CSS.highlights.set("found",new Highlight(...ranges));
}

function sync(){
  const target=active()||hits[0],n=hits.length;
  $("#status").textContent=cursor>=0?(cursor+1)+" / "+n:n?n+" 处":terms.length?"无结果":"";
  $("#prev").disabled=$("#next").disabled=n<2;
  $("#go").disabled=!n;
  $("#go").textContent=!target?"定位":canSelect(target)?"定位并选中":"仅定位";
  $("#less").disabled=!n;
  $("#clear").hidden=!input.value;
  $(".bar h2").textContent=compact()?"查找「"+input.value.trim()+"」":"查找画板";
  results.querySelector("[aria-current]")?.removeAttribute("aria-current");
  for(const row of results.querySelectorAll("[data-fold]")){
    const state=board.dataset.reveal===row.dataset.fold?"临时展开":"已折叠";
    row.querySelector(".badge").textContent=state;
    row.setAttribute("aria-label",row.title.replace("已折叠",state));
  }
  if(active()){
    const row=results.children[cursor];
    row.setAttribute("aria-current","true");
    if(!compact())row.scrollIntoView({block:"nearest"});
    const description=fillCopy($("#summary"),active());
    $("#spoken").textContent="第 "+(cursor+1)+" 处，"+description;
  }else $("#spoken").textContent="";
}
function setCompact(value){
  if(value===compact())return;
  if(value)savedScroll=results.scrollTop;
  panel.classList.toggle("compact",value);
  if(!value)results.scrollTop=savedScroll;
}
function search(){
  setCompact(false);
  if(previewOrigin){view=previewOrigin;previewOrigin=undefined;}
  board.dataset.reveal=prior?.selected?.fold||"";
  cursor=-1;
  terms=[...new Set(norm(input.value).trim().split(/\s+/u).filter(Boolean))];
  const all=terms.length?entries.filter(matches):[],kind=terms.length?filter.value:"";
  const counts=new Map();
  for(const item of all)counts.set(item.kind,(counts.get(item.kind)||0)+1);
  filter.replaceChildren(new Option("全部类型",""));
  for(const type of new Set(entries.map(item=>item.kind))){
    filter.add(new Option(kinds[type]+(terms.length?" · "+(counts.get(type)||0):""),type));
  }
  filter.value=kind;
  filter.disabled=!terms.length;
  hits=all.filter(item=>!kind||item.kind===kind);
  results.replaceChildren();
  hits.forEach(buildRow);
  if(!hits.length)emptyState(all.length);
  results.scrollTop=0;
  sync();
  lightMatches();
  place();
}
function preview(i,shrink=false){
  if(!hits.length)return;
  previewOrigin??=view;
  cursor=(i+hits.length)%hits.length;
  board.dataset.reveal=active().fold||"";
  if(shrink)setCompact(true);
  sync();
  if(shrink)stage.focus({preventScroll:true});
  else if(!compact()&&!touch.matches)input.focus({preventScroll:true});
  else if(!compact()&&results.contains(document.activeElement))results.children[cursor].focus({preventScroll:true});
  reveal(active());
  place();
}
function expand(focus){
  setCompact(false);
  sync();
  if(focus)input.focus({preventScroll:true});
  else results.children[cursor]?.focus({preventScroll:true});
  if(active())reveal(active());
  place();
}
function show(){
  if(panel.hidden){
    forgetBack();
    prior={view,selected};
    panel.hidden=false;
    $("#open").setAttribute("aria-expanded","true");
    search();
  }
  if(compact())expand(true);
  input.focus();
  input.select();
}
function forgetBack(){
  back=undefined;
  $("#returnBar").hidden=true;
}
function restore(saved){
  view=saved.view;
  selected=saved.selected;
  board.dataset.reveal=selected?.fold||"";
  place();
}
function closeSearch(confirm){
  const target=active()||hits[0];
  if(confirm&&!target)return;
  if(confirm){
    board.dataset.reveal=target.fold||"";
    selected=target;
  }
  setCompact(false);
  panel.hidden=true;
  $("#open").setAttribute("aria-expanded","false");
  input.value="";filter.value="";cursor=-1;terms=[];hits=[];previewOrigin=undefined;
  results.replaceChildren();$("#summary").replaceChildren();$("#spoken").textContent="";
  lightMatches();
  if(confirm){
    back=prior;
    const name=target.kind==="doc"?(target.path.split(" › ")[0]||target.title):target.title;
    $("#receipt").textContent=(canSelect(target)?"已选中":target.locked?"已锁定，仅定位":"已定位")+" · "+name;
    $("#returnBar").hidden=false;
    reveal(target);
    place();
  }else restore(prior);
  prior=undefined;
  stage.focus({preventScroll:true});
}
function navigate(next){
  forgetBack();
  view=next;
  if(cursor>=0)previewOrigin=next;
  place();
}
function zoom(factor,p=room()){
  const z=Math.max(.12,Math.min(3,view.z*factor)),ratio=z/view.z;
  navigate({x:p.cx-(p.cx-view.x)*ratio,y:p.cy-(p.cy-view.y)*ratio,z});
}
function loadSample(key){
  composing=false;ended=-Infinity;drag=undefined;
  sample=samples[key];
  $("#scene").value=key;
  for(const btn of $("nav").children)btn.setAttribute("aria-pressed",String(btn.dataset.key===key));
  document.title=sample.name+" · 查找画板交互原型";
  stage.setAttribute("aria-label",sample.name+"示例画板");
  entries.length=0;
  board.className="";board.replaceChildren();board.dataset.reveal="";
  board.style.width=(sample.w||900)+"px";
  board.style.height=(sample.h||600)+"px";
  sample.draw(board,register);
  selected=previewOrigin=undefined;
  forgetBack();
  panel.hidden=false;
  $("#open").setAttribute("aria-expanded","true");
  setCompact(false);
  view=fit();
  prior={view};
  filter.value="";
  input.value=sample.examples[0];
  search();
  if(!narrow.matches&&!touch.matches)input.focus({preventScroll:true});
}

for(const [key,s] of Object.entries(samples)){
  const tab=add($("nav"),"button","",s.name);
  tab.dataset.key=key;
  tab.onclick=()=>loadSample(key);
  $("#scene").add(new Option(s.name,key));
}
$("#scene").onchange=e=>loadSample(e.target.value);
$("#theme").onclick=()=>document.documentElement.classList.toggle("dark");
$("#open").onclick=show;
$("#reset").onclick=()=>navigate(fit());
$("#plus").onclick=()=>zoom(1.2);
$("#minus").onclick=()=>zoom(1/1.2);
$("#cancel").onclick=()=>closeSearch(false);
$("#clear").onclick=()=>{input.value="";search();input.focus();};
$("#go").onclick=()=>closeSearch(true);
$("#prev").onclick=()=>preview(cursor<0?-1:cursor-1,narrow.matches&&!compact());
$("#next").onclick=()=>preview(cursor+1,narrow.matches&&!compact());
$("#less").onclick=()=>preview(Math.max(cursor,0),true);
$("#expand").onclick=()=>expand(false);
$("#back").onclick=()=>{restore(back);forgetBack();stage.focus();};
$("#dismiss").onclick=()=>{forgetBack();paintMarks();stage.focus();};
filter.onchange=()=>{
  search();
  if(!touch.matches)input.focus({preventScroll:true});
};
input.oninput=()=>{if(!composing)search();};
input.addEventListener("compositionstart",()=>{composing=true;});
input.addEventListener("compositionend",()=>{composing=false;ended=performance.now();search();});
document.addEventListener("keydown",e=>{
  if(e.isComposing||composing||e.keyCode===229)return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="f"){
    e.preventDefault();show();return;
  }
  if(e.target instanceof HTMLSelectElement&&e.key!=="Escape")return;
  if(panel.hidden){
    if(e.key==="Escape"){
      forgetBack();selected=undefined;board.dataset.reveal="";place();
    }
    return;
  }
  if(e.key==="Escape")closeSearch(false);
  else if(e.key==="ArrowDown"||e.key==="ArrowUp"){
    preview(e.key==="ArrowDown"?cursor+1:cursor<0?-1:cursor-1);
  }else if(e.key==="Enter"&&(e.target===input||e.target.closest(".result")||e.target===stage)){
    if(!e.repeat&&performance.now()-ended>45){
      if(e.target.closest(".result"))preview([...results.children].indexOf(e.target.closest(".result")));
      closeSearch(true);
    }
  }else return;
  e.preventDefault();
});
stage.addEventListener("wheel",e=>{
  e.preventDefault();
  const r=stage.getBoundingClientRect();
  zoom(Math.exp(-Math.max(-300,Math.min(300,e.deltaY))*.002),{cx:e.clientX-r.left,cy:e.clientY-r.top});
},{passive:false});
stage.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return;
  stage.setPointerCapture(e.pointerId);
  drag={pointer:e.pointerId,x:e.clientX,y:e.clientY,view};
};
stage.onpointermove=e=>{
  if(!drag||e.pointerId!==drag.pointer)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(Math.abs(dx)+Math.abs(dy)>3)navigate({x:drag.view.x+dx,y:drag.view.y+dy,z:drag.view.z});
};
stage.onlostpointercapture=()=>{drag=undefined;};
const start=location.hash.slice(1);
loadSample(Object.hasOwn(samples,start)?start:"winter");
let size=[stage.clientWidth,stage.clientHeight];
new ResizeObserver(()=>{
  const w=stage.clientWidth,h=stage.clientHeight;
  if(w===size[0]&&h===size[1])return;
  // Keep the same world center even if the keyboard opens and closes during a preview.
  const shift=v=>({x:v.x+(w-size[0])/2,y:v.y+(h-size[1])/2,z:v.z});
  if(prior)prior.view=shift(prior.view);
  if(back)back.view=shift(back.view);
  if(previewOrigin)previewOrigin=shift(previewOrigin);
  view=shift(view);
  size=[w,h];
  place();
  if(active()){reveal(active());place();}
}).observe(stage);

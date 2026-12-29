// Extra boards for the offline prototype. Coordinates are in the board's 900 × 600 space.
(() => {
  const style=document.createElement("style");
  style.textContent=`
    .booking,.materials{color:#292723;line-height:1.5}
    .booking .tree-lines{position:absolute;inset:0;width:900px;height:600px;stroke-width:2.6;pointer-events:none}
    .booking .topic,.booking .fold-hint,.booking .other-hint{
      position:absolute;place-items:center;border-radius:12px;font-size:18px;font-weight:550;
      background:white;border:1px solid #d7dce4
    }
    .booking .topic:not(.folded-content),.booking .fold-hint,.booking .other-hint{display:grid}
    .booking .topic.folded-content{text-align:center;line-height:42px}
    .booking .center{border:none;background:#303c75;color:white;font-size:22px;border-radius:16px}
    .booking .filing{background:#27685f}
    .booking .blue{background:#dceafe;border-color:#aac9ee}
    .booking .green{background:#dcf6ed;border-color:#a1d8c7}
    .booking .purple{background:#f0e6fc;border-color:#d7bfef}
    .booking .gold{background:#f6cd75;border-color:#eab54d}
    .booking .fold-hint,.booking .other-hint{width:30px;height:30px;font-size:15px;border-radius:50%;color:#4c4844}
    .booking:not([data-reveal="其他"]) .other-branch,.booking[data-reveal="其他"] .other-hint{display:none}
    .booking .form-step{background:#eaeeee;border:2px solid #666;border-radius:8px}
    .booking .caption{position:absolute;left:68px;top:468px;font-size:20px;color:#455466}
    .materials .paper,.materials .memo,.materials .stock,.materials .attachment{
      position:absolute;border-radius:12px;border:1px solid #dedcd9;background:white;
      box-shadow:0 2px 5px #3024100a
    }
    .materials .paper,.materials .memo{left:24px;width:434px;padding:24px 26px}
    .materials .paper{top:24px;height:350px}
    .materials .paper h2{font-size:25px;margin:0 0 18px;width:fit-content}
    .materials .paper h3{font-size:18px;margin:20px 0 8px;color:#335a86;width:fit-content}
    .materials p{margin:8px 0 0;font-size:17px;line-height:1.65;width:fit-content}
    .materials .memo{top:396px;height:180px;background:#fff1b6;border-color:#efdfa1}
    .materials .memo h3{font-size:21px;margin:0 0 15px;width:fit-content}
    .materials .lock{position:absolute;top:28px;right:24px;display:flex;align-items:center;gap:5px;font-size:14px;color:#745615}
    .materials .stock,.materials .attachment{left:482px;width:394px}
    .materials .stock{top:24px;height:350px;padding:17px 19px}
    .materials .stock h3{font-size:20px;margin:0 0 12px;width:fit-content}
    .materials .cells{display:grid;grid-template-columns:34px 104px 126px 90px;grid-template-rows:30px repeat(5,48px)}
    .materials .cells div{display:grid;place-items:center;position:relative;border:solid #dde3e8;border-width:1px 0 0 1px}
    .materials .cells div:nth-child(4n){border-right-width:1px}
    .materials .cells div:nth-last-child(-n+4){border-bottom-width:1px}
    .materials .cells .axis{font-size:13px;font-variant-numeric:tabular-nums;color:#5e6875;background:#f6f7f9}
    .materials .cells .heading{background:#e0f0eb;color:#215b50;font-weight:650}
    .materials .attachment{display:flex;align-items:center;gap:16px;height:80px;padding:12px 20px;font-size:18px;font-weight:550}
    .materials .attachment svg{width:30px;height:36px;stroke-width:1.5}
    .materials .attachment small{margin-left:auto;font-size:12px;font-weight:650;letter-spacing:1px}
  `;
  document.head.append(style);
})();

// M5AI-Topic-Tree.mgcanvas, preserving the two independent maps and the saved folds.
function drawBooking(board,register){
  board.classList.add("booking");
  board.innerHTML='<svg class="tree-lines" aria-hidden="true"></svg>';
  const lines=board.firstChild;
  function topic(title,path,x,y,w,h,cls="",meta={}){
    const el=document.createElement("div");
    el.className="topic "+cls;
    el.style.cssText=`left:${x}px;top:${y-h/2}px;width:${w}px;height:${h}px`;
    el.textContent=title;
    board.append(el);
    register(el,{kind:"map",title,path,...meta});
  }
  function link(x,y,toX,toY,color,cls=""){
    const line=document.createElementNS("http://www.w3.org/2000/svg","path");
    const mid=(x+toX)/2;
    line.setAttribute("d",`M${x} ${y} C${mid} ${y} ${mid} ${toY} ${toX} ${toY}`);
    line.setAttribute("stroke",color);
    line.setAttribute("class",cls);
    lines.append(line);
  }
  function hint(x,y,count,cls){
    const el=document.createElement("span");
    el.className=cls;
    el.textContent=count;
    el.setAttribute("aria-label",`已折叠 ${count} 个主题`);
    el.style.cssText=`left:${x}px;top:${y-15}px`;
    board.append(el);
  }
  const blue="#5684bd",green="#3d9680",purple="#996bc2",root="会议室预约";
  topic(root,"",36,235,158,60,"center");
  link(194,235,258,106,blue);
  topic("预约管理",root,258,106,116,48,"blue");
  link(374,106,440,70,blue);
  topic("现场",root+" › 预约管理",440,70,124,44);
  hint(572,70,2,"fold-hint");
  for(const [i,y] of [40,100].entries()){
    link(564,70,642,y,blue,"folded-content");
    topic("复核",root+" › 预约管理 › 现场",642,y,116,44,i?"folded-content":"folded-content gold",
      {ordinal:(i+1)+"/2",fold:"现场"});
  }
  link(374,106,440,142,blue);
  topic("DeskFLOW",root+" › 预约管理",440,142,124,44);
  link(194,235,258,235,green);
  topic("归档",root,258,235,116,48,"green");
  link(374,235,440,205,green);
  topic("复核",root+" › 归档",440,205,124,44);
  link(374,235,440,265,green);
  topic("Cafe\u0301",root+" › 归档",440,265,124,44);
  link(194,235,258,360,purple);
  topic("其他",root,258,360,116,48,"purple");
  hint(382,360,1,"other-hint");
  link(374,360,440,360,purple,"other-branch");
  topic("保留折叠",root+" › 其他",440,360,124,44,"other-branch",{fold:"其他"});

  topic("资料库","",676,484,148,60,"center filing");
  link(676,484,602,448,green);
  topic("索引","资料库",478,448,124,44);
  link(676,484,602,520,green);
  topic("复核","资料库",478,520,124,44);
  topic("复核单","",670,235,160,66,"form-step",{kind:"flow"});
  const text=document.createElement("div");
  text.className="caption";
  text.textContent="独立文字示例";
  board.append(text);
  register(text,{kind:"text",title:text.textContent,path:""});
}

function drawMaterials(board,register){
  board.classList.add("materials");
  board.innerHTML=`
    <div class="paper">
      <h2>换书日交接手册</h2>
      <h3>开场前</h3>
      <p>九点进场，先核对摊位号，再摆好指示牌。</p>
      <p>发放<strong>书券</strong>前，请先核对捐书数量。</p>
      <h3>收摊后</h3>
      <p>收回剩余书券，和已用书券分开装袋。</p>
      <p>清点完毕后，两位值班员在交接表上签字。</p>
    </div>
    <div class="memo">
      <span class="lock"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>已锁定</span>
      <h3>换班提醒</h3>
      <p>备用书券在蓝色文件夹里。</p>
      <p>交班时别忘了把钥匙留给周然。</p>
    </div>
    <div class="stock">
      <h3>领用清单</h3>
      <div class="cells"></div>
    </div>`;
  const paper=board.querySelector(".paper");
  let section="";
  for(const el of paper.children){
    const path=el===paper.firstElementChild?"":paper.firstElementChild.textContent+(el.tagName==="P"?" › "+section:"");
    register(el,{kind:"doc",title:el.textContent,path});
    if(el.tagName==="H3")section=el.textContent;
  }
  for(const el of board.querySelectorAll(".memo h3,.memo p")){
    register(el,{kind:"note",title:el.textContent,path:el.tagName==="P"?"换班提醒":"",locked:true});
  }
  const title=board.querySelector(".stock h3"),grid=board.querySelector(".cells");
  register(title,{kind:"text",title:title.textContent,path:""});
  const rows=[
    ["岗位","物料","数量"],
    ["签到台","空白名牌","30 张"],
    ["兑换台","纸质书券","120 张"],
    ["机动组","备用书券","20 张"],
    ["服务台","印章","2 枚"]
  ];
  function cell(text,cls){
    const el=document.createElement("div");
    el.className=cls;
    el.textContent=text;
    grid.append(el);
    return el;
  }
  for(const label of ["","A","B","C"])cell(label,"axis");
  rows.forEach((row,r)=>{
    cell(r+1,"axis");
    row.forEach((text,c)=>{
      const el=cell(text,r===0?"heading":"");
      register(el,{kind:"table",title:text,path:title.textContent+" › "+"ABC"[c]+(r+1)});
    });
  });
  function file(name,y,color){
    const el=document.createElement("div");
    el.className="attachment";
    el.style.top=y+"px";
    el.innerHTML=`<svg viewBox="0 0 26 32" aria-hidden="true" style="color:${color}">
      <path d="M3 1h13l8 8v19q0 2-2 2H4q-2 0-2-2V3q0-2 1-2Zm13 0v8h8M8 16h10M8 21h7"/>
    </svg><span>${name}</span><small>${name.split(".")[1].toUpperCase()}</small>`;
    board.append(el);
    register(el,{kind:"file",title:name,path:""});
  }
  file("书券印刷稿.pdf",396,"#ac453c");
  file("志愿者排班.xlsx",496,"#28704c");
}

const background = "#17181B", foreground = "#F4F4F5", secondary = "#BCBEC5";
const orange = "#FF914E", muted = "#A2A5AD", green = "#77D9AF";
const states = {
  待办: muted, 进行中: orange, 完成: green, 复验: orange,
  受阻: "#FF8282", 待确认: "#FFD07D", 取消: muted,
};

function line(text, limit) {
  if (typeof text !== "string" || !text.trim() || /[\r\n]/.test(text) || [...text].length > limit)
    throw Error("请用不超过 " + limit + " 字的单行短句");
  return text.trim();
}

export function template(id, {title, now, rows, feedback, choice}, x = 0, y = 0) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 8) throw Error("请汇总为 1–8 条主线");
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 3 || typeof row[1] !== "string" || !Object.hasOwn(states,row[1]))
      throw Error("每行需要任务、有效状态和说明");
  }
  const total = rows.filter(row => row[1] !== "取消").length;
  const done = rows.filter(row => row[1] === "完成").length;
  const height = choice ? Math.max(choice.length===3?688:660,196 + rows.length*82) : 244 + rows.length*64;
  const objects = [{kind:"section", id, title:"AI 进度 · " + line(title, 28), description:"",
    color:"slate", transparent:true, at:{x,y}, width:1080, height, rotation:0}];

  function box(key, left, top, width, h, fill, label = "", size = 16, textColor = foreground,
               align = "left", weight = 500, radius = 0) {
    objects.push({id:id+"."+key, kind:"shape", shape:"rect", at:{x:x+left,y:y+top},
      width, height:h, rotation:0, cornerRadius:radius, fill, stroke:fill, strokeWidth:0,
      label, labelFontSize:size, labelFontWeight:weight, nodeStyle:{keepFill:true,textColor,align}});
  }

  // The header remains a native drag handle. Keep the decision visible next to the work.
  box("base", 4,40,1072,height-44,background,"",16,foreground,"left",500,14);
  box("now", 27,58,784,58,background,line(now,28),25,foreground,"left",700);
  box("count", 843,66,200,42,"#24262C","已完成   "+done+" / "+total,16,
    done===total && total?green:secondary,"center",600,21);
  box("track", 36,132,1008,5,"#36383F");
  box("progress", 36,132,done?Math.round(1008*done/total):1,5,
    !done?"#36383F":done===total?green:orange);

  rows.forEach(([name,state,detail],i)=>{
    const accent = states[state], t = 159+i*(choice?82:64);
    const active = accent===orange, surface = active?"#2D241F":background;
    const tint = active?"#48301F":state==="完成"?"#1B342F":state==="受阻"?"#40242C":"#282A32";
    const right = choice?620:1044;
    box("lane"+i,23,t,right-13,choice?76:58,surface,"",16,foreground,"left",500,10);
    box("index"+i,36,t+(choice?19:10),38,38,tint,state==="完成"?"✓":String(i+1),15,accent,"center",700,19);
    box("task"+i,90,t+(choice?1:6),218,choice?32:46,surface,line(name,9),17,foreground,"left",600);
    box("detail"+i,choice?90:325,t+(choice?45:6),choice?510:577,choice?26:46,
      surface,line(detail,32),choice?14:16,secondary);
    box("dot"+i,23,t+15,3,choice?46:28,active?orange:surface);
    box("state"+i,right-92,t+(choice?1:12),92,32,tint,state,14,accent,"center",600,16);
  });

  if (choice) {
    box("rule",650,159,404,height-186,"#202228","",16,foreground,"left",500,16);
    box("hint",674,180,200,32,"#202228","需要你决定",15,orange,"left",600);
    box("feedback",674,226,356,80,"#202228",line(feedback,28),20,foreground,"left",600);
    box("receipt",674,height-201,356,74,"#202228","先选择方案，查看影响后再确认。",16,secondary);
  } else {
    box("rule",36,height-75,1008,1,"#383A40");
    box("hint",30,height-65,88,46,background,"反馈",16,muted);
    box("feedback",132,height-65,915,46,background,line(feedback,50),16,foreground);
    box("receipt",36,height-76,32,3,total && done===total?green:orange);
  }
  return objects;
}

// Control creation uses the workbench's native operation, separate from ordinary shapes.
export function choiceControls(frame, {choice,rows,impacts=choice}, group) {
  if (!choice) return [];
  const row = rows.findIndex(r=>r[1]==="待确认");
  if (row<0 || rows.filter(r=>r[1]==="待确认").length!==1 ||
      !Array.isArray(choice) || choice.length<2 || choice.length>3)
    throw Error("单选需要一条待确认任务和 2–3 个选项");
  const options = choice.map(s=>line(s,18));
  if (new Set(options).size!==options.length || options.some(s=>s.includes("、")))
    throw Error("选项不能重名或含顿号");
  if (!Array.isArray(impacts) || impacts.length!==options.length) throw Error("请为每个选项提供一条说明");
  return controlsForRow(frame, row, rows[row][0], options, group, impacts.map(s=>line(s,36)));
}

export function controlsForRow(frame, row, label, options, group, impacts) {
  const {id,at:{x,y},height} = frame;
  const ref = suffix=>({id:id+"."+suffix});
  const badge = ref("state"+row), receipt = ref("receipt");
  const text = (target,value)=>({click:true,target,field:"text",value});
  const base = {op:"control",x:x+670,width:358};
  // Radio clicks only stage a draft. The ordinary button commits it in a single undo step.
  return [
    {...base,...ref("pick"),y:y+320,height:options.length*45+14,label,config:{
      version:1,kind:"radio",options,
      settings:{layout:"column",variant:"cards",hideLabel:true,...(group?{group}:{})},
      effects:[text(badge,"待提交"),...options.map((equals,i)=>({...text(receipt,impacts[i]),equals}))]}},
    {...base,...ref("submit"),y:y+height-110,height:54,label:"确认并继续",config:{
      version:1,kind:"button",target:badge,field:"text",command:"set",value:"已确认",
      settings:{when:"待提交",accent:orange,variant:"leading",icon:"arrow"},
      aliases:{pick:ref("pick"),gate:badge},
      effects:options.map(option=>({...text(receipt,"已确认 · "+option),
        conditions:[{alias:"pick",field:"value",op:"eq",equals:option}]}))}},
  ];
}

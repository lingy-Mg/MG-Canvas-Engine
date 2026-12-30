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

export const cardKeys = ["topic","tag","context","divider","caption","answer","next","result"];

export function template(id, {title, now, rows, feedback, choice, decision}, x = 0, y = 0) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 8) throw Error("请汇总为 1–8 条主线");
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 3 || typeof row[1] !== "string" || !Object.hasOwn(states,row[1]))
      throw Error("每行需要任务、有效状态和说明");
  }
  const total = rows.filter(row => row[1] !== "取消").length;
  const done = rows.filter(row => row[1] === "完成").length;
  const card = decision || choice;
  const rowStep = card?80:64;
  const height = card ? Math.max(choice?.length===3?760:716,180 + rows.length*rowStep) : 244 + rows.length*rowStep;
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
  box("now", 27,card?44:58,card?594:784,card?60:58,background,line(now,28),card?21:25,foreground,"left",700);
  box("count", card?464:843,card?117:66,card?158:200,card?30:42,card?background:"#24262C","已完成   "+done+" / "+total,card?14:16,
    done===total && total?green:secondary,"center",600,21);
  const bar = card?412:1008;
  box("track", 36,card?130:132,bar,5,"#36383F");
  box("progress", 36,card?130:132,done?Math.round(bar*done/total):1,5,
    !done?"#36383F":done===total?green:orange);

  rows.forEach(([name,state,detail],i)=>{
    const accent = states[state], t = 159+i*rowStep;
    const active = accent===orange, surface = active?"#2D241F":background;
    const tint = active?"#48301F":state==="完成"?"#1B342F":state==="受阻"?"#40242C":"#282A32";
    const right = card?620:1044;
    box("lane"+i,23,t,right-13,card?76:58,surface,"",16,foreground,"left",500,10);
    box("index"+i,36,t+(card?19:10),38,38,tint,state==="完成"?"✓":String(i+1),15,accent,"center",700,19);
    box("task"+i,90,t+(card?1:6),218,card?32:46,surface,line(name,9),17,foreground,"left",600);
    box("detail"+i,card?90:325,t+(card?45:6),card?510:577,card?24:46,
      surface,line(detail,32),card?14:16,secondary);
    box("dot"+i,23,t+15,3,card?46:28,active?orange:surface);
    box("state"+i,right-92,t+(card?1:12),92,32,tint,state,14,accent,"center",600,16);
  });

  if (card) {
    const pending = rows.find(r=>r[1]==="待确认");
    // Older callers used feedback as the question.
    const d = decision ?? {task:pending?.[0],question:feedback,context:pending?.[2],next:"确认后继续处理「"+pending?.[0]+"」。"};
    const related = rows.filter(r=>r[0]===d.task);
    if (related.length!==1 || (choice ? related[0]!==pending || d.answer!==undefined :
        related[0][1]!=="完成" || !d.answer || !related[0][2].includes(d.answer)))
      throw Error("问题卡必须对应唯一的待确认任务，或已记录该答案的完成任务");
    const surface="#202228", accent=choice?orange:green, tint=choice?"#403026":"#1B342F";
    box("rule",650,55,404,height-82,surface,"",16,foreground,"left",500,16);
    box("hint",669,65,240,32,surface,d.task,16,accent,"left",600);
    box("tag",939,65,92,32,tint,choice?"单选":"已确认",14,accent,"center",600,16);
    box("topic",669,109,362,46,surface,line(title,28),14,muted);
    box("feedback",669,167,362,62,surface,line(d.question,28),21,foreground,"left",700);
    box("context",669,241,362,67,surface,line(d.context,54),15,secondary);
    if (choice) {
      box("divider",676,height-278,352,1,"#3A3C42");
      box("receipt",669,height-265,362,59,surface,"选择一项，查看对「"+d.task+"」的影响。",16,foreground);
      box("next",669,height-194,362,66,surface,line(d.next,40),15,secondary);
    } else {
      // Keep the existing receipt below the new answer when replacing a live question in place.
      box("receipt",670,337,364,154,tint,"",16,foreground,"left",500,12);
      box("answer",684,346,338,50,tint,line(d.answer,18),19,green,"left",700);
      box("result",684,410,338,70,tint,line(d.result,36),15,foreground);
      box("divider",676,519,352,1,"#3A3C42");
      box("caption",669,539,362,36,surface,"后续处理",15,muted,"left",600);
      box("next",669,590,362,76,surface,line(d.next,40),16,foreground);
    }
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

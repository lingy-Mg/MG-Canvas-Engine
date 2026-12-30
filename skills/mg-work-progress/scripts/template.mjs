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
  const footer = 244 + rows.length * 64;
  const height = footer + (choice ? 84 : 0);
  const objects = [{kind:"section", id, title:"AI 进度 · " + line(title, 28), description:"",
    color:"slate", transparent:true, at:{x,y}, width:1080, height, rotation:0}];

  function box(key, left, top, width, h, fill, label = "", size = 16, textColor = foreground,
               align = "left", weight = 500, radius = 0) {
    objects.push({id:id+"."+key, kind:"shape", shape:"rect", at:{x:x+left,y:y+top},
      width, height:h, rotation:0, cornerRadius:radius, fill, stroke:fill, strokeWidth:0,
      label, labelFontSize:size, labelFontWeight:weight, nodeStyle:{keepFill:true,textColor,align}});
  }

  // Keep the native section handle accessible for moving the whole panel.
  box("base", 4, 40, 1072, height-44, background,"",16,foreground,"left",500,8);
  box("now", 30, 58, 788, 60, background, line(now,28), 25, foreground, "left", 700);
  box("count", 832, 60, 212, 56, background, "已完成   "+done+" / "+total, 18, secondary, "right");
  box("track", 39, 128, 1002, 5, "#393B41");
  box("progress", 39, 128, done ? Math.round(1002*done/total) : 1, 5,
    !done ? "#393B41" : done === total ? green : orange);

  rows.forEach(([name,state,detail],i)=>{
    const accent = states[state], t = 153 + i*64;
    const surface = accent === orange ? "#30251F" : background;
    box("lane"+i, 23,t,1034,58,surface,"",16,foreground,"left",500,8);
    box("index"+i, 31,t+6,46,46,surface,"0"+(i+1),15,accent,"center",600);
    box("task"+i, 91,t+6,218,46,surface,line(name,9),18,foreground,"left",600);
    box("detail"+i, 325,t+6,577,46,surface,line(detail,32),16,secondary);
    box("dot"+i, 934,t+25,8,8,accent,"",16,foreground,"left",500,4);
    box("state"+i, 956,t+6,90,46,surface,state,16,accent,"center",600);
  });
  box("rule", 39,footer-75,1002,1,"#383A40");
  box("hint", 30,footer-65,88,46,background,choice?"单选":"反馈",16,muted);
  box("feedback", 132,footer-65,915,46,background,line(feedback,50),16,foreground);
  return objects;
}

// Control creation uses the workbench's native operation, separate from ordinary shapes.
export function choiceControls(frame, {choice,rows}) {
  if (!choice) return [];
  const row = rows.findIndex(r=>r[1]==="待确认");
  if (row<0 || rows.filter(r=>r[1]==="待确认").length!==1 ||
      !Array.isArray(choice) || choice.length<2 || choice.length>3)
    throw Error("单选需要一条待确认任务和 2–3 个选项");
  const options = choice.map(s=>line(s,choice.length===2?18:12));
  if (new Set(options).size!==options.length || options.some(s=>s.includes("、")))
    throw Error("选项不能重名或含顿号");
  return controlsForRow(frame, row, rows[row][0], options);
}

export function controlsForRow(frame, row, label, options) {
  const {id,at:{x,y},height} = frame;
  const ref = suffix=>({id:id+"."+suffix});
  const base = {op:"control",y:y+height-90,height:64};
  return [
    {...base,...ref("pick"),x:x+36,width:790,label,config:{
      version:1,kind:"radio",options,settings:{layout:"row",variant:"cards",hideLabel:true}}},
    {...base,...ref("submit"),x:x+846,width:198,label:"确认选择",config:{
      version:2,kind:"button",command:"script",
      aliases:{pick:ref("pick"),answer:ref("detail"+row),badge:ref("state"+row),
        light:ref("dot"+row),message:ref("feedback")},
      script:[
        'require(pick.value != "", "请先选择一个方案")',
        'content.set(answer, pick.value)',
        'content.set(badge, "已确认")',
        'style.set(badge, "color", "#77D9AF")',
        'style.set(light, "fill", "#77D9AF")',
        'content.set(message, concat("已确认 · ", pick.value, "。如需改选，请重新选择并确认。"))',
      ].join("\n")}},
  ];
}

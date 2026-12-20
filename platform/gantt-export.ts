import {calendarDay} from "../core/calendar-date.ts";
import {branchColors,calendarTicks,dependencyPath,ganttBar,tickGroups,type Bar} from "../features/gantt-calendar.ts";
import {taskDuration,type GanttPlan,type GanttRow} from "../features/gantt.ts";

function csvField(value:unknown){
  const raw=String(value??"");
  // Keep untrusted labels as text when opened in a spreadsheet.
  const text=/^\s*[=+@-]|^[\t\r\n]/u.test(raw)?"'"+raw:raw;
  return '"'+text.replaceAll('"','""')+'"';
}

export function ganttCsv(plan:GanttPlan){
  const lines=[["序号","任务 ID","上级 ID","层级","任务名称","负责人","类型","开始日期","结束日期","工期（天）","进度","状态","前置任务 ID","冲突项 ID","待补日期 ID"]];
  for(const row of plan.rows){
    const {topic,start,finish,status,progress}=row;
    lines.push([String(row.number),topic.id,row.parentId??"",String(row.depth+1),topic.text,topic.task?.owner??"",
      row.summary?"汇总":!start?"未排期":topic.endDate?"任务":"里程碑",start??"",finish??"",String(taskDuration(row)??""),
      progress+"%",status,topic.task?.predecessors?.join(" ")??"",row.conflicts.join(" "),row.waiting.join(" ")]);
  }
  return "\ufeff"+lines.map(line=>line.map(csvField).join(",")).join("\r\n")+"\r\n";
}

const xml=(s:string)=>s.toWellFormed().replace(/[\u0000-\u001f\ufffe\uffff]/gu," ").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
function short(s:string,n:number){
  const chars=Array.from(s);
  return xml(chars.length>n?chars.slice(0,n-1).join("")+"…":s);
}

/** Render the entire outline, not just virtualized rows. Use a bounded time axis for long schedules. */
export function ganttSvg(plan:GanttPlan){
  const {map,rows,first,last,today}=plan,title=map.topics[map.rootId].text;
  const start=calendarDay(first||today)!,end=calendarDay(last||today)!,days=end-start+1;
  const chart=Math.min(3200,Math.max(920,days*32)),zoom=Math.min(44,chart/days);
  const axis={start,end,zoom,width:chart};
  const x=(day:number)=>(day-start)*zoom,left=576,width=left+chart+48,top=126,h=38,height=top+rows.length*h+48;
  const svg=[`<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Microsoft YaHei, sans-serif" font-size="13" fill="#282725">
<title>${xml(title)} · 甘特图</title><defs><marker id="end" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L6 3L0 6Z" fill="#677383"/></marker></defs>
<rect width="100%" height="100%" fill="#fff"/>
<rect y="68" width="100%" height="58" fill="#f5f5f6"/>
<rect x="24" y="23" width="5" height="25" rx="2" fill="#ff6000"/>
<text x="42" y="43" font-size="21" font-weight="bold">${short(title,30)} · 甘特图</text>
<text x="${width-24}" y="42" text-anchor="end" fill="#514f4c">${first?first+" — "+last:"未排期"}　 已完成 ${plan.done} / ${plan.total}　 总进度 ${plan.progress}%　 冲突 ${plan.conflicts}</text>
<g fill="#615f5c"><text x="24" y="103">任务名称</text><text x="252" y="103">负责人</text><text x="334" y="103">日期</text><text x="510" y="103">进度</text></g>`];
  const ticks=calendarTicks(start,end,zoom);
  for(const tick of ticks){
    const a=Math.max(0,x(tick.day)),b=Math.min(chart,x(Math.min(end+1,tick.end)));
    const at=left+a;
    if(tick.weekend)svg.push(`<rect x="${at}" y="96" width="${b-a}" height="${height-132}" fill="#f6f6f7"/>`);
    svg.push(`<path d="M${at} 96V${height-36}" stroke="#e6e7ea"/>`);
    const label=tick.label.split(" ")[0];
    if(b-a>=label.length*8)svg.push(`<text x="${left+(a+b)/2}" y="115" text-anchor="middle">${label}</text>`);
  }
  for(const group of tickGroups(ticks)){
    const a=Math.max(0,x(group.day)),b=Math.min(chart,x(Math.min(end+1,group.end)));
    if(b-a>76)svg.push(`<text x="${left+a+5}" y="88" font-weight="bold">${group.label}</text>`);
  }
  const bars=new Map<string,{bar:Bar;y:number}>(),shapes:string[]=[];
  rows.forEach((row,i)=>{
    const {topic,progress}=row,y=top+h*i+h/2,indent=Math.min(90,row.depth*14);
    const color=branchColors[row.branch%branchColors.length],name=short(topic.text,Math.floor((210-indent)/14));
    svg.push(`<path d="M20 ${y-h/2}H${width-20}" stroke="#e6e7ea"/>
<g><title>${xml(topic.text)}</title><rect x="${24+indent}" y="${y-6}" width="4" height="12" rx="2" fill="${color}"/>
<text x="${36+indent}" y="${y+5}" font-weight="${topic.childIds.length?700:400}">${name}</text>
<text x="252" y="${y+5}">${short(topic.task?.owner??"—",5)}</text>
<text x="334" y="${y+5}" font-size="12" fill="${row.conflicts.length||row.status==="已逾期"?"#b3273b":"#525862"}">${range(row)}</text>
<text x="510" y="${y+5}">${progress}%</text></g>`);
    const bar=ganttBar(row,axis);
    if(!bar)return;
    const a=left+bar.x,w=bar.width;
    bars.set(topic.id,{bar:{...bar,x:a},y});
    if(bar.milestone)shapes.push(`<path d="M${a} ${y}l8 -8 8 8 -8 8Z" fill="${color}"/>`);
    else if(row.summary)shapes.push(`<path d="M${a} ${y-4}h${w}v11l-5 -6H${a+5}l-5 6Z" fill="${color}"/>`);
    else shapes.push(`<rect x="${a}" y="${y-9}" width="${w}" height="18" rx="4" fill="${color}" fill-opacity=".24" stroke="${color}"/>
<rect x="${a}" y="${y-9}" width="${w*progress/100}" height="18" rx="4" fill="${color}"/>`);
  });
  for(const row of rows){
    const to=bars.get(row.topic.id);
    if(!to)continue;
    for(const id of row.topic.task?.predecessors??[]){
      const from=bars.get(id);
      if(from)svg.push(`<path d="${dependencyPath(from.bar,from.y,to.bar,to.y,h)}" fill="none" stroke="${row.conflicts.includes(id)?"#c4414b":"#677383"}" stroke-width="1.3" marker-end="url(#end)"/>`);
    }
  }
  for(const shape of shapes)svg.push(shape);
  svg.push(`<text x="24" y="${height-14}" fill="#646364">图个明白　·　${today}　　菱形为里程碑，括线为分支汇总，箭头指向后续任务。</text></svg>`);
  return svg.join("\n")+"\n";
}
function range(row:GanttRow){
  return !row.start?"未排期":!row.summary&&!row.topic.endDate?row.start:row.start+" – "+row.finish;
}

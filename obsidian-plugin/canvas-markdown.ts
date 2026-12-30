import type {BoardObject,ShapeObject} from "../core/document.ts";
import type {TaskMember} from "../core/task-links.ts";
import {formatTodos,parseTodos} from "../features/todo.ts";
import {documentMedia,type MediaPath} from "./canvas-media.ts";

function table(rows:string[][]){
  const lines=rows.map(row=>"| "+row.map(cell=>cell.replaceAll("\\","\\\\").replaceAll("|","\\|")
    .replace(/\r\n?|\n/g,"<br>")).join(" | ")+" |");
  lines.splice(1,0,"| "+rows[0].map(()=>"---").join(" | ")+" |");
  return lines.join("\n");
}

export function annotated(label:string,note?:string){
  return note?label+"\n\n> "+note.replace(/\r\n?|\n/g,"\n> "):label;
}

function taskText(task:TaskMember){
  return [task.text,task.date,task.endDate,task.owner,task.progress===undefined?undefined:task.progress+"%"]
    .filter(Boolean).join(" · ");
}

export function shapeText(item:ShapeObject & {taskLinks?:readonly TaskMember[]},path:MediaPath){
  const {label,content}=item;
  if(content?.ranking){
    const {tiers,pool}=content.ranking,media=new Map(content.media?.map(m=>[m.path,m.assetId]));
    return [label,...[...tiers,{name:"待排",items:pool}].map(t=>"- "+t.name+"　"+t.items.map(i=>
      (i.image?"![["+path(media.get(i.image)!)+"]]":"")+i.text).join("、"))].join("\n");
  }
  if(content?.kind==="todo"||content?.kind==="calculator"){
    const body=content.kind==="todo"?formatTodos(parseTodos(label)):label;
    return (content.title?"### "+content.title+"\n\n":"")+body;
  }
  const body=annotated(documentMedia(item,path),item.note);
  return [item.assetId?"![["+path(item.assetId)+"]]":undefined,body,...item.taskLinks?.map(taskText)??[]]
    .filter(part=>part!==undefined).join("\n\n");
}

// These become static Markdown cards in a separate file. Include off-screen
// dates, checklist state and task details even when the board view hides them.
export function objectText(item:Extract<BoardObject,{kind:"table"|"gantt"|"calendar"|"timer"|"text"}>){
  switch(item.kind){
    case "text":return item.text;
    case "table":return table(item.cells.map(row=>row.map(cell=>cell.text)));
    case "calendar":{
      const days=new Set([...Object.keys(item.entries),...Object.keys(item.holidays??{})]);
      const lines=[...days].sort().map(day=>"- "+[day,item.holidays?.[day],item.entries[day]?.replaceAll("\n","\n  ")]
        .filter(Boolean).join("　"));
      return ["### "+item.month,...lines,...item.taskLinks?.map(t=>"- "+taskText(t))??[]].join("\n");
    }
    case "gantt":{
      const numbers=new Map(item.tasks.map((t,i)=>[t.id,String(i+1)]));
      const rows=item.tasks.map(t=>[numbers.get(t.id)!,t.text,t.parentId?numbers.get(t.parentId)!:"",t.date??"",t.endDate??"",t.owner??"",
        (t.progress??0)+"%",t.predecessors?.map(id=>numbers.get(id)).join("、")??""]);
      return "### "+item.title+"\n\n"+table([["编号","任务","上级","开始","结束","负责人","进度","前置任务"],...rows]);
    }
    case "timer":{
      const progress=item.progress;
      return [item.title,item.mode==="countdown"?"倒计时 "+(progress?.durationSeconds??item.seconds)+" 秒":"正计时",
        progress&&"已用 "+progress.elapsedMs/1000+" 秒",...progress?.splitsMs?.map(ms=>"- "+ms/1000+" 秒")??[]]
        .filter(Boolean).join("\n");
    }
  }
}

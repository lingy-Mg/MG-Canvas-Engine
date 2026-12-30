import {createHash, randomUUID} from "node:crypto";
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {isDeepStrictEqual} from "node:util";
import {template} from "./template.mjs";

const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0,20);
const belongs = (id, area) => id === area || id.startsWith(area+".");

function freeSpace(view, obstacles, {width, height}, fixed) {
  const pad = 64;
  if (obstacles.some(b => !b || ![b.min.x,b.min.y,b.max.x,b.max.y].every(Number.isFinite)))
    throw Error("存在边界未知的对象，暂停排版");
  const clear = ({x,y}) => obstacles.every(({min,max}) =>
    x+width+pad <= min.x || x >= max.x+pad || y+height+pad <= min.y || y >= max.y+pad);
  if (fixed) {
    if (!clear(fixed)) throw Error("原区域周围的空间不足，请合并分支");
    return fixed;
  }
  const {min,max} = view;
  const cx = Math.round((min.x+max.x-width)/2), cy = Math.round((min.y+max.y-height)/2);
  const xs = [cx, Math.ceil(min.x+pad), Math.floor(max.x-width-pad)];
  const ys = [cy, Math.ceil(min.y+pad), Math.floor(max.y-height-pad)];
  const candidates = xs.flatMap(x=>ys.map(y=>({x,y})));
  // Try the visible area first, then adjacent space. Never move the user's camera.
  for (const {min,max} of obstacles.slice(0,64)) {
    candidates.push({x:Math.ceil(max.x+pad),y:cy}, {x:Math.floor(min.x-width-pad),y:cy},
      {x:cx,y:Math.ceil(max.y+pad)}, {x:cx,y:Math.floor(min.y-height-pad)});
  }
  const distance = p => Math.hypot(p.x-cx,p.y-cy);
  const visible = p => p.x>=min.x && p.y>=min.y && p.x+width<=max.x && p.y+height<=max.y;
  return candidates.sort((a,b)=>Number(visible(b))-Number(visible(a)) || distance(a)-distance(b)).find(clear) ??
    {x:Math.ceil(obstacles.reduce((right,b)=>Math.max(right,b.max.x),cx)+pad),y:cy};
}

async function readPages(call, status, query) {
  const objects = [];
  let offset = 0, viewport;
  do {
    const page = await call("canvas_read", {...query,baseRevision:status.revision,offset});
    if (page.board.id !== status.board.id || page.revision !== status.revision ||
        page.offset !== offset || page.busy || page.readOnly) throw Error("工作台已变化或忙碌");
    objects.push(...page.objects);
    viewport = page.viewport;
    offset = page.nextOffset;
    if (offset == null ? objects.length !== page.total : offset !== objects.length || !page.objects.length)
      throw Error("画板分页不完整");
  } while (offset != null);
  return {objects,viewport};
}

async function inspect(call, status, area) {
  const page = await readPages(call,status,{detail:"full",query:area,limit:10});
  const mine = page.objects.filter(o=>belongs(o.id,area));
  if (mine.some(o=>o.locked || o.hidden || o.group)) throw Error("进度对象已锁定、隐藏或编组");
  const objects = new Map(mine.map(o=>[o.id,o.object]));
  const epoch = status.revision.slice(0,status.revision.lastIndexOf("."));
  const stamp = objects.size ? digest([area,status.board.id,epoch,[...objects.values()]]) : status.revision;
  return {objects,stamp};
}

// 'call' is the live canvas tool transport. No disk edits, view changes or global undo.
export async function progress(call, key, input) {
  if (typeof key !== "string" || !/^[a-zA-Z0-9_-]{8,48}$/.test(key)) throw Error("请为本次对话提供唯一短码");
  const area = "progress."+key;
  const status = await call("canvas_read",{detail:"status"});
  if (status.busy || status.readOnly || status.blockingReasons?.length) throw Error("工作台只读或忙碌");
  const {board,revision:baseRevision} = status;
  if (input && input.board !== board.id) throw Error("活动画板已切换");
  const {objects,stamp} = await inspect(call,status,area);
  const frame = objects.get(area);
  if (!input) return {board,area,stamp,at:frame?.at,labels:[...objects.values()].map(o=>o.label||o.title).filter(Boolean)};
  if (input.stamp !== stamp || (objects.size && frame?.kind !== "section"))
    throw Error("修订或进度区已改变，请核对用户修改和撤销");
  const size = template(area,input.data)[0];
  let at = frame?.at;
  if (!frame || size.height > frame.height) {
    const page = await readPages(call,status,{detail:"summary",limit:100});
    if (page.objects.length !== board.objectCount) throw Error("缺少画板边界");
    const obstacles = page.objects.filter(o=>!objects.has(o.id)).map(o=>o.bounds);
    at = freeSpace(page.viewport.bounds,obstacles,size,at);
  }
  const target = template(area,input.data,at.x,at.y);
  const ids = new Set(target.map(o=>o.id));
  if ([...objects.keys()].some(id=>!ids.has(id))) throw Error("保留原有任务行，移出范围请标为取消");
  const operations = [];
  for (const value of target) {
    const old = objects.get(value.id);
    if (!old) {
      operations.push({op:"create",value});
      continue;
    }
    if (old.kind !== value.kind) throw Error("对象类型不匹配");
    const fields = Object.fromEntries(Object.entries(value).filter(([k,v])=>!isDeepStrictEqual(v,old[k])));
    if (Object.keys(fields).length) operations.push({op:"update",id:value.id,fields});
  }
  if (!operations.length) return {area,at,stamp,changed:false};
  if (status.canRedo) throw Error("画板还有可重做的操作，暂停同步以保留重做历史");
  const plan = await call("canvas_plan",{baseRevision,operations,retain:true,brief:true,minFontPx:0,
    ...(frame && target.length === objects.size ? {ids:[...ids]} : {})});
  const {after} = plan;
  if (plan.boardId !== board.id || plan.revision !== baseRevision || !plan.planId || plan.removed ||
      after.incomplete || after.truncated || after.issues.some(issue=>issue.ids.some(id=>ids.has(id))))
    throw Error("预演不完整或发现排版问题，未写入");
  const edit = await call("canvas_edit",{baseRevision,operationId:randomUUID(),planId:plan.planId,brief:true,label:"更新对话进度"});
  const result = await inspect(call,{board,revision:edit.appliedRevision},area);
  if (target.some(o=>!isDeepStrictEqual(o,result.objects.get(o.id)))) throw Error("回读与预期不同，先检查进度区");
  return {area,at,stamp:result.stamp,changed:true,revision:edit.appliedRevision,dirty:edit.dirty};
}

if (import.meta.main) {
  try {
    const [cli,board,stamp,file] = process.argv.slice(2);
    if (!cli || board !== "status" && (!board || !stamp || !file))
      throw Error("node progress.mjs <mgcanvas.exe> status | <boardId> <stamp> <json文件或->");
    const key = process.env.MG_PROGRESS_KEY || (process.env.CODEX_THREAD_ID && digest(process.env.CODEX_THREAD_ID));
    if (!key) throw Error("请为本对话指定 MG_PROGRESS_KEY");
    function call(name,args) {
      const run = spawnSync(cli,["call",name,"--stdin"],{input:JSON.stringify(args),encoding:"utf8",windowsHide:true,timeout:15000});
      if (run.error) throw run.error;
      const reply = JSON.parse(run.stdout);
      if (run.status || !reply.ok) throw Error(reply.code+" "+reply.message);
      return reply;
    }
    const data = board === "status" ? undefined : JSON.parse(readFileSync(file === "-" ? 0 : file,"utf8").replace(/^\uFEFF/,""));
    console.log(JSON.stringify(await progress(call,key,data ? {board,stamp,data} : undefined)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

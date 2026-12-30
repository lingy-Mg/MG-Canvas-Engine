import {createHash, randomUUID} from "node:crypto";
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {isDeepStrictEqual} from "node:util";
import {setTimeout as sleep} from "node:timers/promises";
import {cardKeys, choiceControls, controlsForRow, template} from "./template.mjs";

const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0,20);
const belongs = (id, area) => id === area || id.startsWith(area+".");

function freeSpace(view, obstacles, {width, height}, fixed) {
  const pad = 64;
  if (obstacles.some(b => !b || ![b.min.x,b.min.y,b.max.x,b.max.y].every(Number.isFinite)))
    throw Error("存在边界未知的对象，暂停排版");
  const clear = ({x,y}) => obstacles.every(({min,max}) =>
    x+width+pad <= min.x || x >= max.x+pad || y+height+pad <= min.y || y >= max.y+pad);
  if (fixed) {
    // Growing downwards does not change an existing, user-chosen horizontal gap.
    if (obstacles.some(({min,max})=>min.x<fixed.x+width && max.x>fixed.x &&
        max.y>fixed.y && min.y<fixed.y+height+pad)) throw Error("原区域周围的空间不足，请合并分支");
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
        page.offset !== offset || page.readOnly) throw Error("工作台已变化");
    if (page.busy) throw Object.assign(Error("工作台忙碌"),{code:"BUSY"});
    if (viewport && query.scope==="viewport" && !isDeepStrictEqual(viewport.bounds,page.viewport.bounds))
      throw Error("视口已经移动，请重新选址");
    objects.push(...page.objects);
    viewport = page.viewport;
    offset = page.nextOffset;
    if (offset == null ? objects.length !== page.total : offset !== objects.length || !page.objects.length)
      throw Error("画板分页不完整");
  } while (offset != null);
  return {objects,viewport};
}

async function place(call,status,objects,size,fixed) {
  // Restrict the search to a fully visible site, including its safety margin.
  if (status.regionRead && !status.hasHidden) {
    const page = await readPages(call,status,{scope:"viewport",detail:"bounds",limit:100});
    const {min,max} = page.viewport.bounds;
    const at = freeSpace(page.viewport.bounds,page.objects.filter(o=>!objects.has(o.id)).map(o=>o.bounds),size,fixed);
    if (at.x>=min.x+64 && at.y>=min.y+64 && at.x+size.width+64<=max.x && at.y+size.height+64<=max.y) return at;
  }
  const page = await readPages(call,status,{detail:status.regionRead?"bounds":"summary",limit:100});
  if (page.objects.length !== status.board.objectCount) throw Error("缺少画板边界");
  return freeSpace(page.viewport.bounds,page.objects.filter(o=>!objects.has(o.id)).map(o=>o.bounds),size,fixed);
}

// Relative offsets survive a drag of the entire section. An individual card move
// still changes the fingerprint. The document revision guards the actual commit.
function relative(objects,area) {
  const origin=objects.get(area)?.at;
  if (!origin) throw Error("进度区已改变，找不到原区域框");
  const offset = (a,b)=>Math.round((a-b)*1e6)/1e6;
  return [...objects.values()].map(o=>({...o,at:{x:offset(o.at.x,origin.x),y:offset(o.at.y,origin.y)}}));
}

async function inspect(call, status, area) {
  const lookup = status.regionRead ? {detail:"bounds",idPrefix:area} : {detail:"summary",query:area};
  const page = await readPages(call,status,{...lookup,limit:100});
  const ids = page.objects.filter(o=>belongs(o.id,area)).map(o=>o.id);
  if (ids.length>60+cardKeys.length) throw Error("进度区的对象数量超出模板范围");
  const mine = ids.length ? (await readPages(call,status,{detail:"full",ids,limit:10})).objects : [];
  if (mine.some(o=>o.locked || o.hidden || o.group)) throw Error("进度对象已锁定、隐藏或编组");
  const objects = new Map(mine.map(o=>[o.id,o.object]));
  const epoch = status.revision.slice(0,status.revision.lastIndexOf("."));
  const stamp = objects.size ? digest([area,status.board.id,epoch,relative(objects,area)]) : status.revision;
  return {objects,stamp,epoch};
}

function decision({objects,epoch}, area, board) {
  const pick = objects.get(area+".pick"), submit = objects.get(area+".submit");
  if (!pick && !submit) return;
  const refs = submit?.interaction?.aliases;
  const row = Array.from({length:8},(_,i)=>i).find(i=>refs?.gate?.id===area+".state"+i);
  if (row===undefined || pick?.interaction?.kind!=="radio" || submit?.interaction?.kind!=="button" ||
      refs?.pick?.id!==pick.id || !objects.has(area) || !objects.has(area+".receipt"))
    throw Error("进度区的单选控件已变化");
  const {options,value,settings} = pick.interaction;
  const group = settings?.group;
  const impacts = pick.interaction.effects?.slice(1).map(effect=>effect.value);
  if (!group || !Array.isArray(options) || impacts?.length!==options.length ||
      !controlsForRow(objects.get(area),row,pick.label,options,group,impacts)
      .every(op=>matchesControl(objects.get(op.id),op))) throw Error("单选配置已被修改，请先核对");
  const badge = objects.get(refs.gate.id), receipt = objects.get(area+".receipt");
  const confirmed = badge.label==="已确认" && options.includes(value) && receipt.label==="已确认 · "+value;
  // Bind the wait to this particular prompt, including the session, but allow the three
  // fields that the native radio and confirmation button can change.
  const ticket = row+"."+digest(group)+"."+digest([board,epoch,area,relative(objects,area).map(o=>{
    if (o.id===pick.id) {
      const config = {...o.interaction};
      delete config.value;
      return {...o,interaction:config};
    }
    return o.id===badge.id || o.id===receipt.id ? {...o,label:null} : o;
  })]);
  return {label:pick.label,question:objects.get(area+".feedback")?.label,options,selected:value||null,confirmed:confirmed?value:null,ticket};
}

function matchesControl(item, op) {
  if (!item?.interaction) return false;
  const config = {...item.interaction};
  if (config.kind==="radio") delete config.value;
  return item.label===op.label && item.width===op.width && item.height===op.height &&
    Math.abs(item.at.x-op.x)<1e-6 && Math.abs(item.at.y-op.y)<1e-6 && isDeepStrictEqual(config,op.config);
}

// 'call' is the live canvas tool transport. No disk edits, view changes or global undo.
export async function progress(call, key, input) {
  if (typeof key !== "string" || !/^[a-zA-Z0-9_-]{8,48}$/.test(key)) throw Error("请为本次对话提供唯一短码");
  const area = "progress."+key;
  const status = await call("canvas_read",{detail:"status"});
  if (status.busy || status.readOnly || status.blockingReasons?.length) throw Error("工作台只读或忙碌");
  const {board,revision:baseRevision} = status;
  if (input && input.board !== board.id) throw Error("活动画板已切换");
  const snapshot = await inspect(call,status,area);
  const {objects,stamp} = snapshot;
  const frame = objects.get(area);
  const choice = decision(snapshot,area,board.id);
  if (!input) return {board,sessionId:snapshot.epoch,area,stamp,at:frame?.at,choice,labels:[...objects.values()]
    .map(o=>(o.label||o.title||"").slice(0,100)).filter(Boolean)};
  if (input.stamp !== stamp || (objects.size && frame?.kind !== "section"))
    throw Error("修订或进度区已改变，请核对用户修改和撤销");
  if ((choice || input.data.choice) && !status.programmingEnabled)
    throw Error("当前窗口未开启原型设计，请在聊天中确认");
  const size = template(area,input.data)[0];
  let at = frame?.at;
  if (!frame || size.height > frame.height) {
    at = await place(call,status,objects,size,at);
  }
  const target = template(area,input.data,at.x,at.y);
  const controls = choiceControls(target[0],input.data,objects.get(area+".pick")?.interaction.settings.group ?? randomUUID());
  const ids = new Set(target.map(o=>o.id));
  const operations = [];
  if (choice) {
    ids.add(area+".pick");
    ids.add(area+".submit");
    if ((controls.length || input.data.decision) && ["feedback","context","topic"].some(key=>{
      const id=area+"."+key;
      return objects.has(id) && objects.get(id).label!==target.find(item=>item.id===id)?.label;
    })) throw Error("请保留原问题和背景，换题前先处理当前问题");
    if (controls.length) {
      if (choice.confirmed || !controls.every(op=>matchesControl(objects.get(op.id),op)))
        throw Error("请先核对并处理原单选问题，不覆盖已确认的选择");
      if (choice.selected) {
        const gate = objects.get(area+".submit").interaction.aliases.gate.id;
        for (const value of target) if (value.id===gate || value.id===area+".receipt")
          value.label = objects.get(value.id).label;
      }
    } else {
      const resolved = input.data.rows.some(([name,state,detail])=>name===choice.label &&
        (state==="取消" || (state==="完成" && choice.confirmed && detail.includes(choice.confirmed))));
      if (!resolved) throw Error("请保留单选控件，或在对应行记录已确认的选项");
      const card=input.data.decision;
      if (card && (card.task!==choice.label || card.answer!==choice.confirmed))
        throw Error("问题卡与已确认的选项不符");
      operations.push({op:"remove",id:area+".submit"},{op:"remove",id:area+".pick"});
    }
  }
  for (const key of cardKeys) {
    const id=area+"."+key;
    if (objects.has(id) && !ids.has(id)) {
      operations.push({op:"remove",id});
      ids.add(id);
    }
  }
  if ([...objects.keys()].some(id=>!ids.has(id))) throw Error("保留原有任务行，移出范围请标为取消");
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
  if (!choice) for (const op of controls) {
    operations.push(op);
    ids.add(op.id);
  }
  if (!operations.length) return {area,at,stamp,choice,changed:false};
  if (status.canRedo) throw Error("画板还有可重做的操作，暂停同步以保留重做历史");
  const plan = await call("canvas_plan",{baseRevision,operations,retain:true,brief:true,minFontPx:0,
    ...(status.regionRead || frame && ids.size === objects.size ? {ids:[...ids]} : {})});
  const {after} = plan;
  if (plan.boardId !== board.id || plan.revision !== baseRevision || !plan.planId ||
      plan.removed !== operations.filter(op=>op.op==="remove").length ||
      after.incomplete || after.truncated || after.issues.some(issue=>issue.ids.some(id=>ids.has(id))))
    throw Error("预演未通过，未写入 "+JSON.stringify(after.issues.filter(i=>i.ids.some(id=>ids.has(id))).slice(0,4)));
  const edit = await call("canvas_edit",{baseRevision,operationId:randomUUID(),planId:plan.planId,brief:true,label:"更新对话进度"});
  const result = await inspect(call,{...status,revision:edit.appliedRevision},area);
  if (target.some(o=>!isDeepStrictEqual(o,result.objects.get(o.id))) ||
      result.objects.size!==target.length+controls.length ||
      controls.some(op=>!matchesControl(result.objects.get(op.id),op))) throw Error("回读与预期不同，先检查进度区");
  return {area,at,stamp:result.stamp,choice:decision(result,area,board.id),changed:true,revision:edit.appliedRevision,dirty:edit.dirty};
}

// Bind all pages, preview, write and readback to the same opening, even if focus changes.
export async function boardTransport(exchange,boardId,sessionId) {
  function pinned(target){
    const call=(name,args)=>exchange(name,{...args,...target});
    call.wait=(baseRevision,timeoutMs)=>call("canvas_wait",{baseRevision,timeoutMs});
    return call;
  }
  // Discovery can temporarily omit a window during a save. Send a known pair
  // directly so the native host can distinguish BUSY from a closed session.
  if (boardId && sessionId) return pinned({boardId,sessionId});
  if (sessionId) throw Error("指定会话时需要画板 ID");
  let directory;
  try { directory=await exchange("canvas_boards",{}); }
  catch(error) {
    // Older workbenches only accept commands for their active board.
    if (error.code!=="NOT_FOUND") throw error;
    return async(name,args)=>{
      const reply=await exchange(name,args);
      if (boardId && reply.board && reply.board.id!==boardId) throw Error("旧版工作台的活动画板已切换");
      return reply;
    };
  }
  if (!boardId) {
    const active=await exchange("canvas_read",{detail:"status"});
    boardId=active.board.id;
    sessionId=active.revision.slice(0,active.revision.lastIndexOf("."));
  }
  const matches=directory.boards.filter(b=>b.boardId===boardId && (!sessionId || b.sessionId===sessionId));
  if (matches.length!==1) throw Error(matches.length?"画板 ID 有多个副本，请用 MG_PROGRESS_SESSION 指定会话":"目标画板或会话不可用");
  return pinned({boardId,sessionId:matches[0].sessionId});
}

// Stay in the calling AI turn. Native waits leave each editor's command queue free.
export async function waitForChoice(call,key,board,ticket,{seconds=120,interval=1250,signal}={}) {
  if (!/^[a-zA-Z0-9_-]{8,48}$/.test(key) || !board || !/^[0-7](\.[a-f0-9]{20}){2}$/.test(ticket) ||
      !Number.isInteger(seconds) || seconds<1 || seconds>1800) throw Error("请指定画板、问题回执和 1–1800 秒等待时间");
  const area = "progress."+key, deadline = Date.now()+seconds*1000;
  let revision;
  do {
    signal?.throwIfAborted();
    let status;
    try { status=await call("canvas_read",{detail:"status"}); }
    catch(error) { if(error.code!=="BUSY") throw error; }
    if (!status) {
      await sleep(Math.min(interval,Math.max(1,deadline-Date.now())),undefined,{signal});
      continue;
    }
    if (status.board.id!==board || status.readOnly || !status.programmingEnabled)
      throw Error("活动画板或权限已变化，已停止等待");
    if (!status.busy && !status.blockingReasons?.length && status.revision!==revision) {
      try {
        const ids = [area, area+".pick", area+".submit", area+".state"+ticket[0], area+".receipt"];
        const probe = await readPages(call,status,{detail:"full",ids});
        if (probe.objects.some(o=>o.locked || o.hidden || o.group)) throw Error("单选区已锁定、隐藏或编组");
        const current = new Map(probe.objects.map(o=>[o.id,o.object]));
        const group = current.get(area+".pick")?.interaction?.settings?.group;
        if (!group || digest(group)!==ticket.split(".")[1]) throw Error("问题已更换");
        if (current.get(area+".state"+ticket[0])?.label==="已确认") {
          const snapshot = await inspect(call,status,area);
          const choice = decision(snapshot,area,board);
          if (choice?.ticket!==ticket || !choice.confirmed) throw Error("问题已更换或进度区已变化，请重新核对");
          return {event:"confirmed",board,area,ticket,stamp:snapshot.stamp,
            index:choice.options.indexOf(choice.confirmed),confirmed:choice.confirmed};
        }
        revision = status.revision;
      } catch (error) {
        if (error.code!=="STALE" && error.code!=="BUSY") throw error;
      }
    }
    if (call.wait && revision===status.revision && !status.busy && !status.blockingReasons?.length) {
      try {
        await call.wait(revision,Math.max(1,Math.min(10000,deadline-Date.now())));
        continue;
      } catch(error) { if(error.code!=="BUSY") throw error; }
    }
    await sleep(Math.min(interval,Math.max(1,deadline-Date.now())),undefined,{signal});
  } while (Date.now()<deadline);
  return {event:"timeout",board,area,ticket};
}

if (import.meta.main) {
  try {
    const [cli,board,stamp,file,seconds] = process.argv.slice(2);
    if (!cli || board !== "status" && (!board || !stamp || !file))
      throw Error("node progress.mjs <mgcanvas.exe> status [boardId] | wait <boardId> <ticket> [秒] | <boardId> <stamp> <json文件或->");
    const key = process.env.MG_PROGRESS_KEY || (process.env.CODEX_THREAD_ID && digest(process.env.CODEX_THREAD_ID));
    if (!key) throw Error("请为本对话指定 MG_PROGRESS_KEY");
    function exchange(name,args) {
      const run = spawnSync(cli,["call",name,"--stdin"],{input:JSON.stringify(args),encoding:"utf8",windowsHide:true,timeout:15000});
      if (run.error) throw run.error;
      const reply = JSON.parse(run.stdout);
      if (run.status || !reply.ok) throw Object.assign(Error(reply.code+" "+reply.message),{code:reply.code});
      return reply;
    }
    const target=board==="status"||board==="wait"?stamp:board;
    const call=await boardTransport(exchange,target,process.env.MG_PROGRESS_SESSION);
    if (board==="wait") {
      console.log(JSON.stringify(await waitForChoice(call,key,stamp,file,{seconds:Number(seconds??120)})));
    } else {
      const data = board === "status" ? undefined : JSON.parse(readFileSync(file === "-" ? 0 : file,"utf8").replace(/^\uFEFF/,""));
      console.log(JSON.stringify(await progress(call,key,data ? {board,stamp,data} : undefined)));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

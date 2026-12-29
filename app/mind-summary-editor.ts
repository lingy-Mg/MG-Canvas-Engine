import {isDirectionalMindLayout,type Id,type MindMap,type MindSummary} from "../core/document.ts";
import type {Box,Camera,Point,Rect} from "../core/geometry.ts";
import {screenToWorld} from "../core/geometry.ts";
import {allocateId} from "../core/id.ts";
import {getMap,revealTopicPath,visibleTopic,type TopicRef} from "../features/mindmap.ts";
import {mapLocalPoint,topicWorldBox} from "../features/mindmap-layout.ts";
import {putMindSummary,removeMindSummary} from "../features/mindmap-summary.ts";
import type {SummaryDecor} from "../renderers/canvas2d/mindmap-summary.ts";
import {hitSummaryLayouts,layoutMindSummaries,measureSummary,summarySide,type SummaryHit} from "../scene/mindmap-summary.ts";
import {summaryColors} from "../scene/mindmap-summary-paint.ts";
import type {EditorSession} from "../session/editor.ts";
import {tr} from "./i18n.ts";
import {summaryViewBounds} from "./mind-summary-directory.ts";
import type {MenuEntry,WorkspaceUI} from "./react/workspace-ui.ts";
import type {TextOverlay} from "./text-editor.ts";

type Host={
  ready:()=>boolean;prepare:()=>void;refresh:()=>void;invalidate:()=>void;
  notice:(message:string)=>void;copy:(text:string)=>Promise<void>|void;
  frame:(area:Rect)=>void;dismiss:()=>void;
  reveal:(box:Box,fontSize?:number)=>void;endFocus:()=>void;
};
type Selection={map:MindMap;summary:MindSummary;generation:symbol};
type Drag={id:number;type:string;start:Point;current:Point;offset:number};
export type SummaryDirectoryView=Readonly<{
  map:MindMap;topicId?:Id;currentId?:Id;focusCanvas:()=>void;choose:(summary:MindSummary)=>void;
}>;
export type SourcePickerView=Readonly<{
  map:MindMap;ids:readonly Id[];error?:string;
  toggle:(id:Id)=>string|undefined;finish:()=>void;focusCanvas:()=>void;history:(redo:boolean)=>void;
}>;

function sourceError(map:MindMap,ids:readonly Id[]){
  if(!isDirectionalMindLayout(map.layout))return tr("请在向左、向右或双向脑图中添加概要");
  if(ids.includes(map.rootId))return tr("请选择至少两个非中心主题");
  if(ids.length&&!summarySide(map,ids))return tr("请先选择同一侧的主题");
}

/** A summary selection is independent of the tree selection. In particular,
 * Delete and branch commands must never operate on highlighted sources. */
export class MindSummaryEditor {
  private selection?:Selection;
  private draft?:SummaryDecor;
  private hover?:SummaryDecor;
  private drag?:Drag;
  // Picking is a draft. Even an extra undo at its start must leave the board alone.
  private past:(readonly Id[])[]=[];
  private future:(readonly Id[])[]=[];
  private toolsVisible=false;
  private previousView?:Camera;
  private lastTouch?:{id:Id;time:number};
  constructor(private editor:EditorSession,private ui:WorkspaceUI,private canvas:HTMLCanvasElement,
    private overlay:TextOverlay,private host:Host){
    ui.on("mind-summary-add","click",()=>this.create());
    ui.on("mind-summary-frame","click",()=>this.frame());
    ui.on("mind-summary-sources","click",()=>this.editSources());
    ui.on("mind-summary-apply","click",()=>this.applySources());
    ui.on("mind-summary-close","click",()=>this.cancel());
    ui.on("mind-summary-delete","click",()=>this.remove());
    ui.on("mind-summary-reset","click",()=>this.resetPosition());
    ui.on("mind-summary-rename","click",()=>this.rename());
    ui.on("mind-summary-copy","click",()=>void this.copy());
  }
  get pointer(){return this.drag;}
  get picking(){return this.draft?.mode==="sources";}
  get canUndo(){return !!this.past.length;}
  get canRedo(){return !!this.future.length;}
  get active(){return !!this.selection;}
  focusSummary(id:Id,summaryId:Id){
    const map=getMap(this.editor,id),summary=map?.summaries?.find(row=>row.id===summaryId);
    if(map&&summary)this.select({map,summary,generation:this.editor.generation});
  }
  bookmark(){
    const selection=this.selection,view=this.previousView;
    return ()=>{if(selection&&this.current(selection))this.select(selection,false,view);};
  }
  get decor(){return this.draft??this.hover;}
  private editable(map:MindMap){
    const e=this.editor;
    return getMap(e,map.id)===map&&e.isInEditingScope(map.id)&&!e.groupAt(map.id)&&!e.isLocked(map.id)&&!e.isHidden(map.id);
  }
  private current(s:Selection){
    return s.generation===this.editor.generation&&this.editable(s.map);
  }
  private selectedMap(){
    const e=this.editor;
    if(e.selectedIds.length!==1||!e.selection)return;
    const map=getMap(e,e.selection);
    if(map&&this.editable(map))return map;
  }
  private hasRange(){
    const e=this.editor;
    return !this.active&&e.selectedTopics.size>0&&e.selectedElementCount>=2&&!e.selectionLocked&&
      e.selectedIds.every(id=>e.selectedTopics.has(id));
  }
  private range(warn:boolean){
    if(!this.hasRange())return;
    const map=this.selectedMap();
    if(!map){if(warn)this.host.notice(tr("请选择同一张脑图里的主题"));return;}
    const topicIds=[...this.editor.selectedTopics.get(map.id)!];
    const error=sourceError(map,topicIds);
    if(error){if(warn)this.host.notice(error);return;}
    return {map,topicIds};
  }
  private paint(s:Selection,mode:SummaryDecor["mode"],summary=s.summary):SummaryDecor{
    const {map}=s;
    const existing=map.summaries?.find(row=>row.id===summary.id);
    const display=existing===summary?map:{...map,summaries:existing?
      map.summaries!.map(row=>row===existing?summary:row):[...map.summaries??[],summary]};
    const layout=mode==="sources"&&summary.topicIds.length<2?undefined:
      layoutMindSummaries(display).find(row=>row.summary.id===summary.id);
    return {map,summary,mode,layout};
  }
  private focus(){this.canvas.focus({preventScroll:true});}
  private frame(restore=true){
    const s=this.selection,layout=this.draft?.layout;
    if(!s||!this.current(s)||this.picking||!this.host.ready())return;
    if(restore&&this.previousView){
      const previous=this.previousView;
      this.previousView=undefined;
      this.editor.setCamera(previous);
    }else if(layout){
      this.previousView??=this.editor.camera;
      this.host.frame(summaryViewBounds(s.map,layout));
    }
    this.host.refresh();this.focus();
  }
  private select(s:Selection,reveal=false,previous=this.previousView){
    if(!this.current(s))return;
    this.endPicking();
    this.host.prepare();
    this.editor.selectObjects([]);
    this.selection=s;
    this.previousView=previous;
    this.hover=undefined;
    this.draft=this.paint(s,"selected");
    this.host.refresh();this.focus();
    if(reveal){
      if(this.draft.layout)this.frame(false);
      else this.host.notice(tr("当前布局隐藏了概要连线"));
    }
  }
  clear(){
    if(!this.selection&&!this.hover)return;
    this.selection=undefined;this.draft=undefined;this.hover=undefined;this.drag=undefined;
    this.previousView=undefined;
    this.endPicking();
    this.host.invalidate();
  }
  private endPicking(){
    this.past=[];this.future=[];
    this.ui.summarySources.set(undefined);
  }
  sync(enabled:boolean){
    if(this.hover&&(!enabled||!this.editable(this.hover.map)||this.hover.mode==="preview"&&!this.hasRange()))this.hover=undefined;
    const s=this.selection;
    if(!s)return;
    const writing=this.draft?.mode==="text";
    if(this.current(s)&&(writing||enabled&&!this.editor.selectedIds.length))return;
    this.clear();
    if(writing&&this.overlay.id===s.summary.id)this.overlay.close();
  }
  tools(enabled:boolean,focused?:TopicRef){
    this.sync(enabled);
    const s=this.selection,show=enabled&&s&&this.draft?.mode!=="text";
    const pick=!!show&&this.picking,edit=!!show&&!pick;
    const add=enabled&&!s&&this.hasRange(),map=edit?s?.map:enabled&&!s&&!add?this.selectedMap():undefined;
    const list=map?.summaries?.length??0;
    const active=!!(add||list||show);
    if(!active&&!this.toolsVisible)return false;
    this.toolsVisible=active;
    const ids=pick?this.draft?.summary.topicIds:undefined;
    const available={add,list:!!list,frame:edit&&!!(this.draft?.layout||this.previousView),
      sources:edit&&!!map&&isDirectionalMindLayout(map.layout),rename:edit,reset:edit&&!!s?.summary.offsetY,
      copy:edit,delete:edit,apply:pick,close:!!show};
    for(const [name,visible] of Object.entries(available))this.ui.patch("mind-summary-"+name,{hidden:!visible});
    const refreshDirectory=()=>{
      if(list&&map){
        this.ui.patch("mind-summary-list",{caption:tr("概要")+" ("+list+")"});
        const topicId=focused?.mapId===map.id&&focused.topicId!==map.rootId?focused.topicId:undefined;
        this.directory(map,topicId,s?.summary.id);
      }else this.ui.summaryDirectory.set(undefined);
      if(edit){
        const frame=this.previousView?tr("返回原视图"):tr("查看范围");
        this.ui.patch("mind-summary-frame",{caption:frame,title:frame,"data-return":this.previousView?"true":undefined});
      }
      this.ui.patch("mind-summary-hidden",{hidden:!edit||!!this.draft?.layout,caption:s?.summary.text,title:s?.summary.text});
    };
    refreshDirectory();
    this.updateSources(pick,ids);
    this.ui.patch("mind-summary-close",{caption:pick?tr("取消"):tr("关闭"),title:pick?tr("取消"):tr("关闭")});
    return active;
  }
  private updateSources(pick:boolean,ids:readonly Id[]|undefined){
    const s=this.selection,count=ids?.length??0;
    const previous=this.ui.summarySources.read();
    const error=s&&ids?sourceError(s.map,ids):undefined;
    if(s&&ids&&(previous?.ids!==ids||previous.map!==s.map||previous.error!==error)){
      this.ui.summarySources.set({map:s.map,ids,error,
        toggle:id=>this.selection===s?this.toggle({mapId:s.map.id,topicId:id}):undefined,
        history:redo=>{if(this.selection===s)this.history(redo,false);},
        finish:()=>{if(this.selection===s)this.applySources();},focusCanvas:()=>this.focus()});
    }else if(!ids&&previous)this.ui.summarySources.set(undefined);
    this.ui.patch("mind-summary-apply",{disabled:count<2||!!error});
    this.ui.patch("mind-summary-count",{hidden:!pick,caption:tr("已选 {n} 项").replace("{n}",String(count))});
    this.ui.patch("mind-summary-hint",{hidden:!pick||count>=2&&!error,caption:error??
      tr("还需选择 {n} 项").replace("{n}",String(Math.max(0,2-count)))});
  }
  menu():MenuEntry|undefined{
    if(!this.hasRange())return;
    const generation=this.editor.generation,range=this.editor.selectedTopics;
    return {key:"mind-summary-add",label:tr("添加概要"),run:()=>{
      this.host.dismiss();
      if(generation===this.editor.generation&&range===this.editor.selectedTopics)this.create();
    }};
  }
  context(id:Id,hit:SummaryHit,show:(items:MenuEntry[])=>void){
    const map=getMap(this.editor,id);
    if(!map||!this.editable(map)||!this.host.ready())return false;
    const s={map,summary:hit.layout.summary,generation:this.editor.generation};
    this.select(s);
    const command=(name:string,label:string,run:()=>void):MenuEntry=>({
      key:"mind-summary-"+name,label,run:()=>{
        this.host.dismiss();if(this.selection===s&&this.current(s))run();
      },
    });
    show([command("sources",tr("编辑来源"),()=>this.editSources()),
      command("rename",tr("修改文字"),()=>this.rename()),
      command("copy",tr("复制文字"),()=>void this.copy()),
      {...command("reset",tr("自动位置"),()=>this.resetPosition()),hidden:!s.summary.offsetY},
      {...command("delete",tr("删除概要"),()=>this.remove()),danger:true}]);
    return true;
  }
  private directory(map:MindMap,topicId?:Id,currentId?:Id){
    const view=this.ui.summaryDirectory,prior=view.read(),generation=this.editor.generation;
    if(prior?.map===map&&prior.topicId===topicId&&prior.currentId===currentId)return;
    const next:SummaryDirectoryView={map,topicId,currentId,focusCanvas:()=>this.focus(),choose:summary=>{
      if(view.read()!==next||!this.host.ready()||!map.summaries?.includes(summary))return;
      this.select({map,summary,generation},true);
    }};
    view.set(next);
  }
  preview(on:boolean){
    if(!on){
      if(this.hover?.mode==="preview"){this.hover=undefined;this.host.invalidate();}
      return;
    }
    if(!this.host.ready()||this.overlay.active)return;
    const range=this.range(false);if(!range)return;
    const s={map:range.map,summary:{id:allocateId("summary"),text:tr("概要"),topicIds:range.topicIds},generation:this.editor.generation};
    this.hover=this.paint(s,"preview");this.host.invalidate();
  }
  point(id?:Id,hit?:SummaryHit){
    if(this.active||this.hover?.mode==="preview")return;
    const map=id&&getMap(this.editor,id);
    if(map&&hit&&this.editable(map)){
      if(this.hover?.summary===hit.layout.summary&&this.hover.map===map)return;
      this.hover={map,summary:hit.layout.summary,layout:hit.layout,mode:"hover"};
    }else if(this.hover)this.hover=undefined;
    else return;
    this.host.invalidate();
  }
  private create(){
    this.preview(false);
    if(!this.host.ready()||this.overlay.active)return;
    const range=this.range(true);if(!range)return;
    this.host.prepare();
    this.editText({map:range.map,generation:this.editor.generation,
      summary:{id:allocateId("summary"),text:"",topicIds:range.topicIds}});
  }
  rename(){
    if(this.selection&&!this.picking)this.editText(this.selection);
  }
  private editText(s:Selection){
    if(!this.current(s)||!this.host.ready()||this.overlay.active)return;
    const {summary,map}=s;
    // A layout change may temporarily hide the summary. Keep title editing available
    // at the center of the viewport, without writing a synthetic anchor into the map.
    const floating=this.selection===s&&!this.draft?.layout;
    const scale=floating?1/this.editor.camera.zoom:(map.scale??1)*(map.boardTransform?.scale??1);
    const frame=(text:string)=>{
      this.draft=this.paint(s,"text",{...summary,text:text||tr("输入概要…")});
      if(floating){
        const {width,height}=measureSummary(this.draft.summary,scale);
        const center=screenToWorld({x:this.canvas.clientWidth/2,y:this.canvas.clientHeight/2},this.editor.camera);
        return {at:{x:center.x-width/2,y:center.y-height/2},width,height,rotation:0};
      }
      const box=this.draft.layout?.box;
      return box&&topicWorldBox(map,box);
    };
    const box=frame(summary.text);
    if(!box){
      this.draft=this.selection?this.paint(s,"selected"):undefined;
      this.host.notice(tr("当前布局隐藏了概要连线"));return;
    }
    this.selection=s;
    const light=summaryColors("light"),dark=summaryColors("dark");
    if(!floating)this.host.reveal(box,16*scale);
    this.overlay.show({...box,kind:"text",id:summary.id,text:summary.text,fontSize:16*scale,align:"center",color:light.text},
      (text,_follow,outside)=>{
        this.host.endFocus();
        if(this.selection!==s)return;
        const previous=this.previousView;
        this.clear();
        if(this.current(s)){
          if(text?.trim())this.store(s,{...summary,text:text.trim()},summary.text?"修改概要":"添加概要",!outside,previous);
          else if(summary.text&&!outside)this.select(s,false,previous);
        }
        this.host.refresh();
        if(!outside)this.focus();
      },{kind:"topic",fill:light.fill,darkFill:dark.fill,darkColor:dark.text,weight:600,layout:value=>{
        const next=frame(value)??box;
        if(!floating)this.host.reveal(next);
        this.host.invalidate();return next;
      }});
    if(document.activeElement instanceof HTMLTextAreaElement){
      document.activeElement.placeholder=tr("输入概要…");
      document.activeElement.setAttribute("aria-label",tr("概要"));
    }
    this.host.refresh();
  }
  private store(s:Selection,summary:MindSummary,label:string,select=true,previous=this.previousView){
    if(!this.current(s))return;
    const next=putMindSummary(s.map,summary);
    const refit=next!==s.map&&this.picking&&(!!previous||!layoutMindSummaries(s.map).some(row=>row.summary===s.summary));
    if(next!==s.map){
      this.clear();
      if(!this.editor.commitEdit({label,patches:[{op:"putObject",value:next}]},s.generation,[])){
        this.host.notice(tr("无法保存概要，请检查来源并重试"));return;
      }
    }
    const map=getMap(this.editor,s.map.id),saved=map?.summaries?.find(row=>row.id===summary.id);
    if(!map||!saved){this.host.notice(tr("无法保存概要，请检查来源并重试"));return;}
    if(select)this.select({map,summary:saved,generation:s.generation},refit,previous);
  }
  private remove(){
    const s=this.selection;
    if(!s||!this.current(s)||this.picking)return;
    this.clear();
    this.editor.commitEdit({label:"删除概要",patches:[{op:"putObject",value:removeMindSummary(s.map,s.summary.id)}]},s.generation,[]);
    this.host.refresh();this.focus();
  }
  private resetPosition(){
    const s=this.selection;if(!s)return;
    const {offsetY,...rest}=s.summary;
    this.store(s,rest,"恢复概要自动位置");
  }
  private async copy(){
    if(!this.selection)return;
    try{await this.host.copy(this.selection.summary.text);this.host.notice(tr("已复制"));}
    catch{this.host.notice(tr("复制失败"));}
  }
  private editSources(){
    const s=this.selection;if(!s||!this.current(s))return;
    if(!isDirectionalMindLayout(s.map.layout)){this.host.notice(tr("当前布局隐藏了概要连线"));return;}
    this.draft=this.paint(s,"sources");this.host.refresh();this.focus();
  }
  toggle(ref:TopicRef):string|undefined{
    const s=this.selection;
    if(!s||this.draft?.mode!=="sources"||!this.current(s))return;
    if(ref.mapId!==s.map.id){this.host.notice(tr("请选择同一张脑图里的主题"));return;}
    const ids=new Set(this.draft.summary.topicIds);
    if(!ids.delete(ref.topicId)){
      ids.add(ref.topicId);
      const error=sourceError(s.map,[...ids]);if(error){this.host.notice(error);return error;}
    }
    this.past.push(this.draft.summary.topicIds);
    if(this.past.length>64)this.past.shift();
    this.future=[];
    this.previewSources(s,[...ids]);
  }
  private previewSources(s:Selection,topicIds:readonly Id[]){
    const {anchor,...summary}=s.summary;
    this.draft=this.paint(s,"sources",{...summary,topicIds});
    this.host.refresh();
  }
  history(redo:boolean,focus=true){
    const s=this.selection,d=this.draft;
    if(!s||d?.mode!=="sources"||!this.current(s))return;
    const ids=(redo?this.future:this.past).pop();
    if(ids){
      (redo?this.past:this.future).push(d.summary.topicIds);
      this.previewSources(s,ids);
    }
    if(focus)this.focus();
  }
  private applySources(){
    const s=this.selection,d=this.draft;
    if(!s||d?.mode!=="sources"||d.summary.topicIds.length<2||sourceError(s.map,d.summary.topicIds))return;
    this.store(s,d.summary,"修改概要来源");
  }
  private cancel(){
    const s=this.selection;
    if(!s)return;
    if(this.picking||this.drag){
      this.endPicking();
      this.drag=undefined;this.draft=this.paint(s,"selected");
    }else this.clear();
    this.host.refresh();this.focus();
  }
  // Adding a folded source can move the badge or create one that does not yet exist in the document.
  expandDraftBadge(point:Point){
    const d=this.draft;
    if(d?.mode!=="sources"||!d.layout?.proxies.length)return false;
    const local=mapLocalPoint(d.map,screenToWorld(point,this.editor.camera));
    const hit=hitSummaryLayouts([d.layout],local,0);
    if(hit?.part!=="proxy")return false;
    this.expand(d.map.id,hit);
    return true;
  }
  private expand(mapId:Id,hit:SummaryHit){
    const map=getMap(this.editor,mapId);
    if(!map||!this.editable(map)||!hit.topicId)return;
    let next=map;
    for(const id of hit.layout.summary.topicIds)if(visibleTopic(map,id)===hit.topicId)next=revealTopicPath(next,id);
    if(next===map)return;
    const s=this.selection,d=this.draft,{past,future,previousView}=this;
    this.clear();
    if(this.editor.commitEdit({label:"展开概要来源",patches:[{op:"putObject",value:next}]},this.editor.generation,[])&&s&&d&&s.map===map){
      const updated=getMap(this.editor,map.id);
      if(updated){
        this.past=past;this.future=future;this.previousView=previousView;
        this.selection={...s,map:updated};this.draft=this.paint(this.selection,d.mode,d.summary);
      }
    }
    this.host.refresh();
  }
  down(mapId:Id,hit:SummaryHit,event:PointerEvent,p:Point){
    const map=getMap(this.editor,mapId);
    if(!map||!this.editable(map))return false;
    if(hit.part==="proxy"){this.expand(mapId,hit);return true;}
    const summary=hit.layout.summary;
    this.select({map,summary,generation:this.editor.generation});
    if(hit.part==="title"){
      if(event.pointerType==="touch"&&this.lastTouch?.id===summary.id&&event.timeStamp-this.lastTouch.time<380){
        this.lastTouch=undefined;this.rename();return true;
      }
      this.drag={id:event.pointerId,type:event.pointerType,start:p,current:p,offset:summary.offsetY??0};
    }
    return true;
  }
  move(id:number,p:Point){
    const drag=this.drag,s=this.selection;
    if(!drag||drag.id!==id||!s)return false;
    drag.current=p;
    if(this.draft?.mode!=="drag"&&Math.abs(p.y-drag.start.y)<3)return true;
    const local=(point:Point)=>mapLocalPoint(s.map,screenToWorld(point,this.editor.camera)).y;
    const offset=drag.offset+(local(p)-local(drag.start))/(s.map.scale??1);
    const zoom=this.editor.camera.zoom*(s.map.scale??1)*(s.map.boardTransform?.scale??1);
    const {offsetY,...rest}=s.summary;
    this.draft=this.paint(s,"drag",Math.abs(offset)*zoom<6?rest:{...rest,offsetY:offset});
    this.host.invalidate();return true;
  }
  up(event:PointerEvent,p:Point){
    if(!this.move(event.pointerId,p)||!this.selection)return false;
    this.drag=undefined;
    if(this.draft?.mode==="drag")this.store(this.selection,this.draft.summary,"移动概要");
    else if(event.pointerType==="touch")this.lastTouch={id:this.selection.summary.id,time:event.timeStamp};
    return true;
  }
  cancelPointer(id?:number){
    if(!this.drag||id!==undefined&&this.drag.id!==id)return;
    this.drag=undefined;
    if(this.selection)this.draft=this.paint(this.selection,"selected");
    this.host.invalidate();
  }
  key(event:KeyboardEvent){
    if(!this.selection||event.isComposing||event.keyCode===229)return false;
    if(event.key==="Escape")this.cancel();
    else if(this.picking){
      if(event.key==="Enter")this.applySources();
      else if(event.key===" "||event.ctrlKey||event.metaKey)return false;
    }else if(event.key==="Delete"||event.key==="Backspace")this.remove();
    else if(event.key==="F2"||event.key==="Enter")this.rename();
    else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="c")void this.copy();
    else return false;
    return true;
  }
}

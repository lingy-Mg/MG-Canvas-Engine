import {localized,tr} from "./i18n.ts";
import {canArrange} from "../features/arrange.ts";
import type {ArrangeCommand} from "../features/arrange.ts";
import {commonTopicAlignment,getMap,planTopicAlignment} from "../features/mindmap.ts";
import type {TopicRef} from "../features/mindmap.ts";
import type {EditorSession} from "../session/editor.ts";
import {movePatches} from "../session/transform.ts";
import {topicAlignmentChoices} from "./property-choices.ts";

// Keep the canvas context menu, keyboard bindings and Windows menu in sync.
export type ArrangeMenuCommand=readonly [ArrangeCommand,string,string?];
export const layerArrangeGroup=localized(()=>([["front",tr("置于顶层"),"Shift+]"],["forward",tr("上移一层"),"]"],["backward",tr("下移一层"),"["],["back",tr("置于底层"),"Shift+["]] as const));
export const geometryArrangeGroups=localized(()=>([
  [["left",tr("左对齐"),"Alt+A"],["center",tr("水平居中"),"Alt+H"],["right",tr("右对齐"),"Alt+D"],
    ["top",tr("顶对齐"),"Alt+W"],["middle",tr("垂直居中"),"Alt+V"],["bottom",tr("底对齐"),"Alt+S"]],
  [["distribute-x",tr("水平等距分布"),"Alt+Shift+H"],["distribute-y",tr("垂直等距分布"),"Alt+Shift+V"]],
  [["same-width",tr("等宽")],["same-height",tr("等高")],["same-size",tr("等宽高")]],
  [["stack-x",tr("排成一行")],["stack-y",tr("排成一列")]],
] as const satisfies readonly (readonly ArrangeMenuCommand[])[]));

const topicAlignments=localized(()=>(topicAlignmentChoices.map(([align,label])=>({align,label,command:`topic-align-${align}` as const}))));
type TopicAlignCommand=typeof topicAlignments[number]["command"];
export type DesktopMenuCommand=ArrangeCommand|TopicAlignCommand|"cut"|"copy"|"paste"|"duplicate"|"delete"|"select-all"|"copy-board-markdown"|"board-find"|"group"|"ungroup"|"enter"|"leave"|"lock"|"unlock"|"unlock-all"|"wrap-section"|"separate";
type Item={command:DesktopMenuCommand;label:string;disabled:boolean;pressed?:boolean};
type Section={title?:string;hint?:string;layout?:"layers"|"align";items:Item[]};
export type DesktopMenuKind="edit"|"arrange";
export type DesktopMenu={kind:DesktopMenuKind;sections:Section[];blocked?:string;run:(command:DesktopMenuCommand)=>void};
type Context={
  cells:boolean;topic?:TopicRef;waypoint:boolean;placing:boolean;
  groups:readonly string[];
};

function topicTargets(editor:EditorSession,topic?:TopicRef){
  if(editor.selectedTopics.size)return editor.selectedTopics.size===editor.selectedIds.length?editor.selectedTopics:undefined;
  if(topic&&editor.selectedIds.length===1&&editor.selection===topic.mapId)return new Map([[topic.mapId,[topic.topicId]]]);
}

export function alignDesktopTopics(editor:EditorSession,topic:TopicRef|undefined,command:TopicAlignCommand){
  if(editor.busy||editor.selectionLocked)return false;
  const targets=topicTargets(editor,topic),align=topicAlignments.find(item=>item.command===command)?.align;
  const changes=targets&&planTopicAlignment(editor.doc,targets,align);
  return !!changes?.size&&editor.commitEdit({label:"修改节点文字对齐",patches:movePatches(changes)},editor.generation);
}

export function desktopMenuSections(kind:DesktopMenuKind,editor:EditorSession,context:Context,only?:ReadonlySet<string>):Section[]{
  const {cells,topic,waypoint,placing,groups}=context;
  const selected=!placing&&editor.selectedIds.length>0,locked=editor.selectionLocked;
  function editMenu():Section[]{
    const canWrite=selected&&!locked,root=topic&&getMap(editor,topic.mapId)?.rootId===topic.topicId;
    const remove=cells?tr("清空单元格"):waypoint?tr("删除拐点"):root?tr("选择整图"):topic?tr("删除分支"):tr("删除");
    return [
      {items:[
        {command:"cut",label:tr("剪切"),disabled:!canWrite||!!root||waypoint},
        {command:"copy",label:tr("复制"),disabled:!selected||waypoint},
        {command:"paste",label:tr("粘贴"),disabled:placing||waypoint||cells&&locked},
      ]},
      {items:[
        {command:"duplicate",label:tr("创建副本"),disabled:!selected||cells||!!topic||waypoint||!!editor.selectedTopics.size},
        {command:"delete",label:remove,disabled:!canWrite},
      ]},
      {items:[
        {command:"select-all",label:cells?tr("选择整表"):tr("全选可见对象"),disabled:!!only&&!only.has("select-all")||!editor.doc.order.some(id=>!editor.isHidden(id))},
        {command:"board-find",label:tr("查找画板"),disabled:false},
        {command:"copy-board-markdown",label:tr("复制整板为 Markdown"),disabled:!editor.doc.order.length},
      ]},
    ];
  }
  if(kind==="edit")return editMenu();
  const objects=selected&&!cells&&!waypoint&&!topic&&!editor.selectedTopics.size,geometry=objects;
  const actions=(commands:readonly ArrangeMenuCommand[],enabled:boolean)=>commands.map(([command,label])=>({
    command,label,disabled:!enabled||!!only&&!only.has(command)||!canArrange(editor,command),
  }));
  function groupAndLockItems(){
    const grouping:Item[]=[];
    const labels={group:tr("创建分组"),ungroup:tr("取消分组"),enter:tr("编辑分组"),leave:tr("退出隔离")};
    for(const command of ["group","ungroup","enter","leave"] as const)if(groups.includes(command))
      grouping.push({command,label:labels[command],disabled:!geometry});
    if(!grouping.length)grouping.push({command:"group",label:labels.group,disabled:true});
    if(editor.prepareAvoidance)grouping.push({command:"separate",label:tr("分开已有重叠…"),disabled:placing||cells||waypoint||!!editor.selectedTopics.size});
    const locks:Item[]=[];
    const all=selected&&editor.lockedSelectionCount===editor.selectedIds.length;
    locks.push({command:"lock",label:all?tr("解锁所选对象"):tr("锁定所选对象"),disabled:!objects||!!editor.selectedTopics.size});
    if(locked&&!all)locks.push({command:"unlock",label:tr("解锁所选对象"),disabled:!objects});
    if(editor.lockCount)locks.push({command:"unlock-all",label:tr("解锁全部对象"),disabled:placing});
    return [...grouping,...locks];
  }
  const groupActions=groupAndLockItems();
  const [front,forward,backward,back]=actions(layerArrangeGroup,objects);
  const targets=selected&&!cells&&!waypoint?topicTargets(editor,topic):undefined;
  const layers:Section={title:tr("图层顺序"),hint:!selected?tr("请先选择对象"):undefined,
    layout:"layers",items:[front,back,forward,backward]};
  const wrap:Item={command:"wrap-section",label:tr("为选区创建区域框"),disabled:!objects||!editor.selectedIds.some(id=>editor.doc.objects[id]?.kind!=="section")};
  if(targets){
    const current=commonTopicAlignment(editor.doc,targets);
    return [{title:tr("主题文字对齐"),hint:locked?tr("选区已锁定"):current?undefined:tr("多种对齐方式"),layout:"align",
      items:topicAlignments.map(({command,label,align})=>({command,label,pressed:current===align,disabled:locked||editor.busy}))}];
  }
  const [align,distribute,size,stack]=geometryArrangeGroups.map(commands=>actions(commands,geometry));
  const hint=locked?tr("选区已锁定"):cells?tr("请先选择整表"):waypoint?tr("请先选择连线"):!geometry||align[0].disabled?tr("按住 Shift 多选"):
    distribute[0].disabled?tr("至少 3 个对象可等距"):undefined;
  return [
    layers,
    {title:tr("对齐与分布"),hint,layout:"align",items:align},
    {items:distribute},
    {title:tr("匹配尺寸"),hint:tr("以首选对象为准"),layout:"align",items:size},
    {layout:"layers",items:stack},
    {items:[...groupActions,wrap]},
  ];
}

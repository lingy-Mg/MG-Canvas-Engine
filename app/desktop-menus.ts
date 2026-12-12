import {canArrange} from "../features/arrange.ts";
import type {ArrangeCommand} from "../features/arrange.ts";
import type {EditorSession} from "../session/editor.ts";

// Keep the canvas context menu, keyboard bindings and Windows menu in sync.
export type ArrangeMenuCommand=readonly [ArrangeCommand,string,string];
export const layerArrangeGroup=[["front","置于顶层","Shift+]"],["forward","上移一层","]"],["backward","下移一层","["],["back","置于底层","Shift+["]] as const;
export const geometryArrangeGroups=[
  [["left","左对齐","Alt+A"],["center","水平居中","Alt+H"],["right","右对齐","Alt+D"],
    ["top","顶对齐","Alt+W"],["middle","垂直居中","Alt+V"],["bottom","底对齐","Alt+S"]],
  [["distribute-x","水平等距分布","Alt+Shift+H"],["distribute-y","垂直等距分布","Alt+Shift+V"]],
] as const satisfies readonly (readonly ArrangeMenuCommand[])[];

export type DesktopMenuCommand=ArrangeCommand|"cut"|"copy"|"paste"|"duplicate"|"delete"|"select-all"|"copy-board-markdown"|"group"|"ungroup"|"wrap-section";
type Item={command:DesktopMenuCommand;label:string;shortcut?:string;disabled:boolean};
type Section={title?:string;hint?:string;layout?:"layers"|"align";items:Item[]};
export type DesktopMenuKind="edit"|"arrange";
export type DesktopMenu={kind:DesktopMenuKind;sections:Section[];blocked?:string;run:(command:DesktopMenuCommand)=>void};
type Context={
  cells:boolean;topic?:"root"|"branch";waypoint:boolean;placing:boolean;
  groups:readonly string[];
};

export function desktopMenuSections(kind:DesktopMenuKind,editor:EditorSession,context:Context):Section[]{
  const {cells,topic,waypoint,placing,groups}=context;
  const selected=!placing&&editor.selectedIds.length>0,locked=editor.selectionLocked;
  if(kind==="edit"){
    const canWrite=selected&&!locked;
    const remove=cells?"清空单元格":waypoint?"删除拐点":topic==="root"?"删除整张脑图":topic?"删除分支":"删除";
    return [
      {items:[
        {command:"cut",label:"剪切",shortcut:"Ctrl+X",disabled:!canWrite||topic==="root"},
        {command:"copy",label:"复制",shortcut:"Ctrl+C",disabled:!selected},
        {command:"paste",label:"粘贴",shortcut:"Ctrl+V",disabled:placing||cells&&locked},
      ]},
      {items:[
        {command:"duplicate",label:"创建副本",shortcut:"Ctrl+D",disabled:!selected||cells||!!topic},
        {command:"delete",label:remove,shortcut:"Delete",disabled:!canWrite},
      ]},
      {items:[
        {command:"select-all",label:cells?"选择整张表格":"全选可见对象",shortcut:"Ctrl+A",disabled:!editor.doc.order.some(id=>!editor.isHidden(id))},
        {command:"copy-board-markdown",label:"复制整板为 Markdown",disabled:!editor.doc.order.length},
      ]},
    ];
  }
  const objects=selected&&!cells&&!waypoint,geometry=objects&&!topic&&!editor.selectedTopics.size;
  const actions=(commands:readonly ArrangeMenuCommand[],enabled:boolean)=>commands.map(([command,label,shortcut])=>({
    command,label,shortcut,disabled:!enabled||!canArrange(editor,command),
  }));
  const grouped=groups.includes("ungroup")||!!editor.editingGroup||!!editor.selectedGroup;
  const [align,distribute]=geometryArrangeGroups.map(commands=>actions(commands,geometry));
  const [front,forward,backward,back]=actions(layerArrangeGroup,objects);
  const hint=locked?"选区已锁定":cells?"请先选中整张表格":!geometry||align[0].disabled?"按住 Shift 多选":
    distribute[0].disabled?"至少 3 个对象可等距":undefined;
  return [
    {title:topic?"整张脑图的图层顺序":"图层顺序",hint:!selected?"请先选择对象":undefined,
      layout:"layers",items:[front,back,forward,backward]},
    {title:"对齐与分布",hint,layout:"align",items:align},
    {items:distribute},
    {items:[
      grouped?{command:"ungroup",label:"取消分组",shortcut:"Ctrl+Shift+G",disabled:!geometry||!groups.includes("ungroup")}:
        {command:"group",label:"创建流程组",shortcut:"Ctrl+G",disabled:!geometry||!groups.includes("group")},
      {command:"wrap-section",label:"为选区创建区域框",disabled:!objects||!editor.selectedIds.some(id=>editor.doc.objects[id]?.kind!=="section")},
    ]},
  ];
}

import {geometryArrangeGroups,layerArrangeGroup} from "./desktop-menus.ts";
import {connectionMenus} from "./connector-options.ts";
import {inkColors} from "./ink-toolbar.ts";
import {paperColors,paperControlId} from "./text-placement.ts";
import {mindLayoutLabels} from "./mind-structure-options.ts";

// Disjoint contexts can reuse a chord, e.g. Enter on a group, a topic and a path.
// A scope is one bit. A command's mask lists the contexts in which it is routed.
export const scope={canvas:1,shape:2,mind:4,cells:8,path:16,outline:32,multiple:64,attachment:128} as const;
export type ShortcutScope=typeof scope[keyof typeof scope];
export type ShortcutPlatform="desktop"|"web"|"native"|"android";
export type ShortcutCommand={id:string;label:string;group:string;mask:number;defaults:string[]};
const {canvas,shape,mind,cells,path,outline,multiple,attachment}=scope;
const board=canvas|shape|mind|cells|multiple|attachment,tools=board|path,all=tools|outline;
type Entry=readonly [id:string,label:string,keys?:string,mask?:number];
export function shortcutCommands(platform:ShortcutPlatform){
  const commands:ShortcutCommand[]=[];
  const desktop=platform==="desktop",layers=platform==="web"||platform==="android";
  function add(group:string,entries:readonly Entry[],scope=board){
    for(const [id,label,keys,mask=scope] of entries)commands.push({id,label,group,mask,defaults:keys?keys.split(" "):[]});
  }
  add("工具",[
    ["tool-select","选择","V"],["tool-hand","平移","H"],["tool-multi","多选"],["tool-shapes","图形工具"],
    ["shape-process","矩形 · 流程","R"],["shape-decision","菱形 · 判断"],["shape-triangle","三角形"],
    ["shape-line","自由直线","L"],["shape-arrow","箭头"],["tool-connect","连接","C"],["tool-mind","脑图","M"],
    ["tool-document","Markdown 文档"],["tool-sticky","便签","T"],["tool-text","无底色便签（文字）"],["tool-table","表格"],
    ["tool-section","区域框"],["tool-path","路径"],["tool-ink","手写","P"],["tool-image","导入图片"],
    ["tool-element-notes","元素或画板备注",undefined,board|outline],
  ],tools);
  add("编辑",[
    ["undo","撤销","Ctrl+Z",all],["redo","重做","Ctrl+Y Ctrl+Shift+Z",all],
    ["cut","剪切","Ctrl+X",board|outline],["copy","复制","Ctrl+C",board|outline],["paste","粘贴","Ctrl+V",board|outline],
    ["duplicate","创建副本","Ctrl+D"],["delete","删除选区或清空单元格","Delete Backspace",board|outline],
    ["select-all","全选","Ctrl+A"],["edit","编辑所选对象","F2 Enter",canvas|shape|cells],
    ["cancel","取消操作或退出组内编辑","Escape",board&~mind],
    ["board-notes","查看全部画板备注"],["add-text","在指针处添加文字"],["add-section","在指针处添加区域框"],
    ["context-menu","打开右键菜单","Shift+F10 ContextMenu",board|outline],
    ["wrap-section","为选区创建区域框"],["select-section-contents","选择区域内对象"],
    ["convert-text","切换便签底色或将文字转为便签"],["convert-markdown","脑图与 Markdown 文档互转"],
    ["copy-markdown","复制对象或分支为 Markdown"],["copy-board-markdown","复制整板为 Markdown"],
    ["download-attachment","下载附件","Enter",attachment],
  ]);
  add("文件",[
    ["save","保存","Ctrl+S",all],["project-open",desktop?"导入为副本":"导入文件"],
    ["project-export-editable","导出易读工程"],["project-export-markdown","导出为 Markdown"],
    ["project-export-png","导出画板为 PNG"],["project-export-html","导出画板为 HTML"],
    ["import-markdown","导入 Markdown 文档"],["mind-import-file","导入脑图文件"],
  ]);
  if(platform!=="android")add("文件",[["project-export","导出工程文件"]]);
  if(desktop)add("文件",[
    ["desktop-file","文件与最近打开"],["project-new","新建画板","Ctrl+N"],["desktop-open","打开文件","Ctrl+O"],
    ["desktop-save-as","另存为","Ctrl+Shift+S"],["desktop-export","打开导出页面"],["desktop-legacy-open","打开旧版现场"],
    ["mind-export-svg","导出脑图 SVG"],["mind-export-pdf","导出脑图 PDF"],["mind-export-pptx","导出脑图 PowerPoint"],
    ["desktop-share","共享画板"],["practice-start","入门练习"],["window-close","关闭窗口","Ctrl+W"],
    ["desktop-minimize","最小化窗口"],["desktop-maximize","最大化或还原窗口"],
  ]);
  else add("文件",[["open","重开最近保存"]]);
  if(platform==="android")add("文件",[["project-new","新建画板"]]);
  add("视图",[
    ["fit","适配画布","0"],["zoom-in","放大","Ctrl+= Ctrl+Shift+="],["zoom-out","缩小","Ctrl+-"],["zoom-reset","实际大小 100%","Ctrl+0"],
    ["pan","按住临时平移","Space"],["drag-snap","拖动吸附"],["toggle-mind-properties","进入属性面板","Alt+F10"],
    ["theme-toggle","切换明暗模式"],["theme-system","外观跟随系统"],["frame-debug","帧率调试"],
    ["settings","打开设置"],["shortcut-settings","自定义快捷键","Ctrl+/",all],
  ]);
  if(platform!=="android")add("视图",[
    ["fullscreen","切换全屏","F11",all],["zen-mode","切换禅模式","Shift+F11",all],
  ]);
  if(layers)add("图层",[
    ["toggle-layers","图层面板"],["layer-hide","隐藏选中图层"],["layer-show-all","显示全部图层"],
    ["layer-lock","临时锁定图层"],["layer-unlock","解锁图层"],["layer-locate","定位到选区"],
    ["layer-newer","上一页图层"],["layer-older","下一页图层"],
  ]);
  add("排列",[
    ...layerArrangeGroup,...geometryArrangeGroups.flat(),["group","创建分组","Ctrl+G"],
    ["lock","锁定或解锁所选对象","Ctrl+Shift+L"],["unlock-all","解锁全部对象"],
    ["ungroup","取消分组","Ctrl+Shift+G"],["enter","编辑组成员","Enter",multiple],
    ["layout","按连接关系整理所选流程"],["layout-downstream","预览排列后续节点",undefined,shape],
  ]);
  add("流程与连线",[
    ["add-node","在指针处添加流程节点"],["picture-node","添加图片流程节点"],
    ["downstream","连接下一步或添加判断分支","Tab",shape],["node-image","添加或替换节点图片",undefined,shape],
    ["remove-node-image","移除节点图片",undefined,shape],["connect-snap","连线吸附"],
    ["add-waypoint","添加拐点"],["rebind-from","重绑起点"],["rebind-to","重绑终点"],
    ["detach-from","解绑起点"],["detach-to","解绑终点"],
    ...connectionMenus.flatMap(([key,label,options])=>options.map(([value,name])=>["connect-"+key+"-"+value,label+" · "+name] as const)),
  ]);
  add("脑图与大纲",[
    ["mind-child","添加子主题","Tab"],["mind-sibling","添加同级主题","Enter"],["mind-edit","编辑主题文字","F2"],
    ["mind-fold","折叠或展开主题"],["mind-up","上移主题","Alt+ArrowUp"],["mind-down","下移主题","Alt+ArrowDown"],
    ["mind-done","退出脑图编辑","Escape",mind],["mind-before","在上方添加同级主题",undefined,mind],
    ["mind-complete","切换主题完成状态","Ctrl+Enter",mind],["mind-whole","选择整张脑图",undefined,mind],
    ["mind-outline","粘贴导入脑图",undefined,board],["outline-toggle","切换脑图与大纲视图",undefined,board|outline],
    ["outline-close","退出大纲","Escape",outline],["outline-locate","定位到脑图",undefined,outline],
    ["outline-complete","大纲中切换完成状态","Space",outline],
    ["outline-find","查找脑图主题和备注","Ctrl+F",outline],
    ["outline-indent","降级为上一项的子主题","Alt+ArrowRight",outline],["outline-outdent","提升一级","Alt+ArrowLeft",outline],
    ["outline-extend-up","向上扩选主题","Shift+ArrowUp",outline],["outline-extend-down","向下扩选主题","Shift+ArrowDown",outline],
    ["outline-first","大纲第一项","Home",outline],["outline-last","大纲最后一项","End",outline],
    ["topic-align-left","节点文字左对齐",undefined,mind],["topic-align-center","节点文字居中",undefined,mind],
    ["topic-align-right","节点文字右对齐",undefined,mind],
    ["mind-add-time","时间轴新增时间点",undefined,mind],
  ],mind|outline);
  add("脑图布局",[
    ...Object.entries(mindLayoutLabels).map(([id,label])=>["map-layout-"+id,"整图 · "+label] as const),
    ...Object.entries(mindLayoutLabels).map(([id,label])=>["branch-layout-"+id,"分支 · "+label] as const),
    ["branch-layout-inherit","分支继承上级布局"],
    ["map-skin-rounded","圆角主题"],["map-skin-square","方角主题"],["map-skin-capsule","胶囊主题"],
    ["map-theme-spectrum","缤纷色板"],["map-theme-indigo","靛蓝色板"],["map-theme-mint","薄荷色板"],["map-theme-warm","暖橙色板"],
  ]);
  add("文字格式",[
    ["format-bold","粗体","Ctrl+B"],["format-italic","斜体","Ctrl+I"],["format-underline","下划线"],["format-strike","删除线"],
    ["format-left","文字居左"],["format-center","文字居中"],["format-right","文字居右"],
    ["format-larger","增大字号"],["format-smaller","减小字号"],
    ["format-paragraph","普通段落"],["format-quote","引用"],["format-bullet","无序列表"],["format-number","有序列表"],
    ...[1,2,3,4,5,6].map(level=>["format-h"+level,"标题 "+level] as const),
  ]);
  add("移动与导航",(["Left","Right","Up","Down"] as const).flatMap((direction,i)=>{
    const label=["左","右","上","下"][i],key="Arrow"+direction;
    return [
      ["move-"+direction,"向"+label+"微移",key,board&~(mind|cells)],
      ["jump-"+direction,"向"+label+"移动 10 个单位","Shift+"+key,board&~(mind|cells)],
      ["topic-"+direction,"向"+label+"切换主题",key,mind|outline],
      ["cell-"+direction,"向"+label+"选择单元格",key,cells],
      ["extend-"+direction,"向"+label+"扩展单元格选区","Shift+"+key,cells],
      ["cell-"+direction+"-edge","向"+label+"跳到表格边缘","Ctrl+"+key,cells],
      ["extend-"+direction+"-edge","向"+label+"选到表格边缘","Ctrl+Shift+"+key,cells],
    ] as const;
  }));
  add("表格",[
    ["cell-next","下一单元格","Tab",cells],["cell-previous","上一单元格","Shift+Tab",cells],
    ["row-select","选择整行"],["row-before","在上方插入行"],["row-after","在下方插入行"],["row-delete","删除行"],
    ["col-select","选择整列"],["col-before","在左侧插入列"],["col-after","在右侧插入列"],["col-delete","删除列"],
    ["row-back","上移一行",undefined,cells],["row-forward","下移一行",undefined,cells],
    ["col-back","左移一列",undefined,cells],["col-forward","右移一列",undefined,cells],
    ["row-fit","适应行高"],["row-even","均分行高"],["col-fit","适应列宽"],["col-even","均分列宽"],
    ["col-asc","按列升序，保留首行"],["col-desc","按列降序，保留首行"],
    ["col-asc-all","按列升序，包含首行"],["col-desc-all","按列降序，包含首行"],
    ["table-fill-down","向下填充",undefined,cells],["table-fill-right","向右填充",undefined,cells],
    ["table-fit-both","适应表格内容"],["table-reset","清除表格格式"],
  ]);
  add("路径",[
    ["path-edit","编辑顶点",undefined,board],["path-insert","插入顶点","I Insert"],["path-convert","切换直线与曲线"],
    ["path-finish","完成路径或插入中点","Enter"],["path-close","闭合路径"],["path-cancel","取消路径操作","Escape"],
  ],path);
  add("图片",[
    ["image-ratio","锁定或解锁比例"],["image-restore","恢复原始比例"],["image-shadow","切换图片阴影"],["image-rotate","旋转 90°"],
  ]);
  add("手写",[
    ["ink-pen","普通笔"],["ink-highlighter","荧光笔"],["ink-eraser","笔迹橡皮"],["ink-thin","细笔触"],["ink-thick","粗笔触"],
    ["ink-finger","手指书写"],...inkColors.map(([name,color])=>["ink-swatch-"+color.slice(1),"笔色 · "+name] as const),
  ]);
  add("便签",paperColors.map(([name,color])=>[paperControlId(color),"纸色 · "+name] as const));
  return commands;
}

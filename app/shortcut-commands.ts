import {tr} from "./i18n.ts";
import {geometryArrangeGroups,layerArrangeGroup} from "./desktop-menus.ts";
import {connectionMenus} from "./connector-options.ts";
import {inkButtons,inkColors,inkOptions} from "./ink-toolbar.ts";
import {paperColors,paperControlId} from "./text-placement.ts";
import {mindLayoutLabels} from "./mind-structure-options.ts";

// Disjoint contexts can reuse a chord, e.g. Enter on a group, a topic and a path.
// A scope is one bit. A command's mask lists the contexts in which it is routed.
export const scope={canvas:1,shape:2,mind:4,cells:8,path:16,outline:32,multiple:64,attachment:128} as const;
export type ShortcutScope=typeof scope[keyof typeof scope];
export type ShortcutPlatform="desktop"|"mac"|"offline"|"web"|"native"|"android";
export type ShortcutCommand={id:string;label:string;group:string;mask:number;defaults:string[]};
const {canvas,shape,mind,cells,path,outline,multiple,attachment}=scope;
const board=canvas|shape|mind|cells|multiple|attachment,tools=board|path,all=tools|outline;
type Entry=readonly [id:string,label:string,keys?:string,mask?:number];
export function shortcutCommands(platform:ShortcutPlatform){
  const commands:ShortcutCommand[]=[];
  const desktop=platform==="desktop"||platform==="mac",offline=platform==="offline",layers=offline||platform==="web"||platform==="android";
  function add(group:string,entries:readonly Entry[],scope=board){
    for(const [id,label,keys,mask=scope] of entries)commands.push({id,label,group,mask,defaults:keys?keys.split(" "):[]});
  }
  add(tr("工具"),[
    ["tool-select",tr("选择"),"V"],["tool-hand",tr("平移"),"H"],["tool-multi",tr("多选")],["tool-shapes",tr("图形工具")],
    ["shape-process",tr("矩形 · 流程"),"R"],["shape-decision",tr("菱形 · 判断")],
    ["shape-line",tr("自由直线"),"L"],["shape-arrow",tr("箭头")],["tool-connect",tr("连接"),"C"],["tool-mind",tr("脑图"),"M"],
    ["tool-document",tr("Markdown 文档")],["tool-sticky",tr("便签"),"T"],["tool-text",tr("无底色便签（文字）")],["tool-table",tr("表格")],["tool-gantt",tr("甘特图")],["tool-todo",tr("待办清单")],["tool-calculator",tr("计算卡片")],["tool-timer",tr("计时器")],["tool-tier",tr("夯和拉")],
    ["tool-section",tr("区域框")],["tool-path",tr("路径")],["tool-ink",tr("手写"),"P"],["tool-image",tr("导入图片")],
    ["tool-element-notes",tr("所选元素的备注"),undefined,board|outline],
  ],tools);
  add(tr("原型设计"),[
    ["shape-rectangle",tr("矩形")],["shape-circle",tr("圆形")],["shape-triangle",tr("三角形")],["shape-capsule",tr("胶囊")],
    ["shape-solid",tr("直线")],["shape-dashed",tr("虚线")],["shape-outline",tr("虚线边框")],
  ],tools);
  add(tr("编辑"),[
    ["board-find",tr("查找画板"),"Ctrl+F"],
    ["undo",tr("撤销"),"Ctrl+Z",all],["redo",tr("重做"),"Ctrl+Y Ctrl+Shift+Z",all],
    ["cut",tr("剪切"),"Ctrl+X",board|outline],["copy",tr("复制"),"Ctrl+C",board|outline],["paste",tr("粘贴"),"Ctrl+V",board|outline],
    ["duplicate",tr("创建副本"),"Ctrl+D"],["delete",tr("删除选区或清空单元格"),"Delete Backspace",board|outline],
    ["select-all",tr("全选"),"Ctrl+A"],["edit",tr("编辑所选对象"),"F2 Enter",canvas|shape|cells],
    ["cancel",tr("取消操作或退出隔离"),"Escape",board&~mind],
    ["board-notes",tr("查看全部画板备注")],["add-text",tr("在指针处添加文字")],["add-section",tr("在指针处添加区域框")],
    ["context-menu",tr("打开右键菜单"),"Shift+F10 ContextMenu",board|outline],
    ["wrap-section",tr("为选区创建区域框")],["select-section-contents",tr("选择区域内对象")],
    ["convert-text",tr("切换便签底色或将文字转为便签")],["convert-markdown",tr("脑图与 Markdown 文档互转")],
    ["copy-markdown",tr("复制对象或分支为 Markdown")],["copy-board-markdown",tr("复制整板为 Markdown")],
    ["download-attachment",tr("下载附件"),"Enter",attachment],
  ]);
  add(tr("文件"),[
    ["save",tr("保存"),"Ctrl+S",all],["project-open",desktop?tr("导入为副本"):tr("导入文件")],
    ["project-export-editable",tr("导出易读工程")],["project-export-markdown",tr("导出为 Markdown")],
    ["project-export-png",tr("导出画板为 PNG")],["project-export-html",tr("导出画板为 HTML")],
    ["import-markdown",tr("导入 Markdown 文档")],["mind-import-file",tr("导入脑图文件")],
  ]);
  if(platform!=="android")add(tr("文件"),[["project-export",tr("导出工程文件")],["project-print",tr("打印预览"),"Ctrl+P",all]]);
  if(desktop||offline)add(tr("文件"),[
    ["desktop-file",tr("文件与最近打开")],["project-new",tr("新建画板"),"Ctrl+N"],["desktop-open",tr("打开文件"),"Ctrl+O"],
    ["desktop-save-as",tr("另存为"),"Ctrl+Shift+S"],["desktop-export",tr("打开导出页面")],["practice-start",tr("入门练习")],
    ["mind-export-svg",tr("导出脑图 SVG")],["mind-export-pdf",tr("导出脑图 PDF")],["mind-export-pptx",tr("导出脑图 PowerPoint")],
  ]);
  if(desktop)add(tr("文件"),[
    ["desktop-legacy-open",tr("打开旧版现场")],["desktop-share",tr("共享画板")],["window-close",tr("关闭窗口"),"Ctrl+W"],
  ]);
  else add(tr("文件"),[["open",tr("重开最近保存")]]);
  if(platform==="desktop")add(tr("文件"),[
    ["desktop-always-on-top",tr("始终置顶"),undefined,all],
    ["desktop-minimize",tr("最小化窗口")],["desktop-maximize",tr("最大化或还原窗口")],
  ]);
  if(platform==="android")add(tr("文件"),[["project-new",tr("新建画板")]]);
  add(tr("视图"),[
    ["fit",tr("适配画布"),"0"],["zoom-in",tr("放大"),"Ctrl+= Ctrl+Shift+="],["zoom-out",tr("缩小"),"Ctrl+-"],["zoom-reset",tr("实际大小 100%"),"Ctrl+0"],
    ["pan",tr("按住临时平移"),"Space"],["drag-snap",tr("拖动吸附")],["toggle-mind-properties",tr("进入属性面板"),"Alt+F10"],
    ["theme-toggle",tr("切换明暗模式")],["theme-system",tr("外观跟随系统")],["frame-debug",tr("帧率调试")],
    ["settings",tr("打开设置")],["shortcut-settings",tr("自定义快捷键"),"Ctrl+/",all],
  ]);
  if(platform!=="android")add(tr("视图"),[
    ["fullscreen",tr("切换全屏"),"F11",all],["zen-mode",tr("切换禅模式"),"Shift+F11",all],
  ]);
  if(layers)add(tr("图层"),[
    ["toggle-layers",tr("图层面板")],["layer-hide",tr("隐藏选中图层")],["layer-show-all",tr("显示全部图层")],
    ["layer-lock",tr("临时锁定图层")],["layer-unlock",tr("解锁图层")],["layer-locate",tr("定位到选区")],
    ["layer-newer",tr("上一页图层")],["layer-older",tr("下一页图层")],
  ]);
  add(tr("排列"),[
    ...layerArrangeGroup,...geometryArrangeGroups.flat(),["group",tr("创建分组"),"Ctrl+G"],
    ["lock",tr("锁定或解锁所选对象"),"Ctrl+Shift+L"],["unlock-all",tr("解锁全部对象")],
    ["ungroup",tr("取消分组"),"Ctrl+Shift+G"],["enter",tr("编辑分组"),"Enter",multiple],
    ["layout",tr("按连接关系整理所选流程")],["layout-downstream",tr("预览排列后续节点"),undefined,shape],
  ]);
  add(tr("流程与连线"),[
    ["add-node",tr("在指针处添加流程节点")],["picture-node",tr("添加图片流程节点")],
    ["downstream",tr("连接下一步或添加判断分支"),"Tab",shape],["node-image",tr("添加或替换节点图片"),undefined,shape],
    ["remove-node-image",tr("移除节点图片"),undefined,shape],["connect-snap",tr("连线吸附")],
    ["add-waypoint",tr("添加拐点")],["rebind-from",tr("重绑起点")],["rebind-to",tr("重绑终点")],
    ["detach-from",tr("解绑起点")],["detach-to",tr("解绑终点")],
    ...connectionMenus.flatMap(([key,label,options])=>options.map(([value,name])=>["connect-"+key+"-"+value,label+" · "+name] as const)),
  ]);
  add(tr("脑图与大纲"),[
    ["mind-child",tr("添加子主题"),"Tab"],["mind-sibling",tr("添加同级主题"),"Enter"],["mind-edit",tr("编辑主题文字"),"F2"],
    ["mind-fold",tr("折叠或展开主题")],["mind-up",tr("上移主题"),"Alt+ArrowUp"],["mind-down",tr("下移主题"),"Alt+ArrowDown"],
    ["mind-done",tr("退出脑图编辑"),"Escape",mind],["mind-before",tr("在前面添加同级主题"),"Shift+Enter",mind],
    ["mind-parent",tr("返回上级主题"),"Ctrl+ArrowUp",mind],["mind-root",tr("选择中心主题"),"Home",mind],
    ["mind-complete",tr("切换主题完成状态"),"Ctrl+Enter",mind],["mind-whole",tr("选择整张脑图"),undefined,mind],
    ["mind-outline",tr("粘贴导入脑图"),undefined,board],["outline-toggle",tr("切换脑图与大纲视图"),undefined,board|outline],
    ["outline-close",tr("退出大纲"),"Escape",outline],["outline-locate",tr("定位到脑图"),undefined,outline],
    ["outline-complete",tr("大纲中切换完成状态"),"Space",outline],
    ["outline-find",tr("查找脑图主题和备注"),"Ctrl+F",outline],
    ["outline-indent",tr("降级为上一项的子主题"),"Alt+ArrowRight"],["outline-outdent",tr("提升一级"),"Alt+ArrowLeft"],
    ["outline-extend-up",tr("向上扩选主题"),"Shift+ArrowUp",outline],["outline-extend-down",tr("向下扩选主题"),"Shift+ArrowDown",outline],
    ["outline-first",tr("大纲第一项"),"Home",outline],["outline-last",tr("大纲最后一项"),"End",outline],
    ["topic-align-left",tr("节点文字左对齐"),undefined,mind],["topic-align-center",tr("节点文字居中"),undefined,mind],
    ["topic-align-right",tr("节点文字右对齐"),undefined,mind],
    ["mind-add-time",tr("时间轴新增时间点"),undefined,mind],
  ],mind|outline);
  add(tr("脑图布局"),[
    ...Object.entries(mindLayoutLabels).map(([id,label])=>["map-layout-"+id,tr("整图 · ")+label] as const),
    ...Object.entries(mindLayoutLabels).map(([id,label])=>["branch-layout-"+id,tr("分支 · ")+label] as const),
    ["branch-layout-inherit",tr("分支继承上级布局")],
    ["map-skin-rounded",tr("圆角主题")],["map-skin-square",tr("方角主题")],["map-skin-capsule",tr("胶囊主题")],
    ["map-theme-spectrum",tr("缤纷色板")],["map-theme-indigo",tr("靛蓝色板")],["map-theme-mint",tr("薄荷色板")],["map-theme-warm",tr("暖橙色板")],
  ]);
  add(tr("文字格式"),[
    ["format-bold",tr("粗体"),"Ctrl+B"],["format-italic",tr("斜体"),"Ctrl+I"],["format-underline",tr("下划线")],["format-strike",tr("删除线")],
    ["format-left",tr("文字居左")],["format-center",tr("文字居中")],["format-right",tr("文字居右")],
    ["format-larger",tr("增大字号")],["format-smaller",tr("减小字号")],
    ["format-paragraph",tr("普通段落")],["format-quote",tr("引用")],["format-bullet",tr("无序列表")],["format-number",tr("有序列表")],
    ...[1,2,3,4,5,6].map(level=>["format-h"+level,tr("标题 ")+level] as const),
  ]);
  add(tr("移动与导航"),(["Left","Right","Up","Down"] as const).flatMap((direction,i)=>{
    const label=[tr("左"),tr("右"),tr("上"),tr("下")][i],key="Arrow"+direction;
    return [
      ["move-"+direction,tr("向")+label+tr("微移"),key,board&~(mind|cells)],
      ["jump-"+direction,tr("向")+label+tr("移动 10 个单位"),"Shift+"+key,board&~(mind|cells)],
      ["topic-"+direction,tr("向")+label+tr("切换主题"),key,mind|outline],
      ["cell-"+direction,tr("向")+label+tr("选择单元格"),key,cells],
      ["extend-"+direction,tr("向")+label+tr("扩展单元格选区"),"Shift+"+key,cells],
      ["cell-"+direction+"-edge",tr("向")+label+tr("跳到表格边缘"),"Ctrl+"+key,cells],
      ["extend-"+direction+"-edge",tr("向")+label+tr("选到表格边缘"),"Ctrl+Shift+"+key,cells],
    ] as const;
  }));
  add(tr("表格"),[
    ["cell-next",tr("下一单元格"),"Tab",cells],["cell-previous",tr("上一单元格"),"Shift+Tab",cells],
    ["row-select",tr("选择整行")],["row-before",tr("在上方插入行")],["row-after",tr("在下方插入行")],["row-delete",tr("删除行")],
    ["col-select",tr("选择整列")],["col-before",tr("在左侧插入列")],["col-after",tr("在右侧插入列")],["col-delete",tr("删除列")],
    ["row-back",tr("上移一行"),undefined,cells],["row-forward",tr("下移一行"),undefined,cells],
    ["col-back",tr("左移一列"),undefined,cells],["col-forward",tr("右移一列"),undefined,cells],
    ["row-fit",tr("适应行高")],["row-even",tr("均分行高")],["col-fit",tr("适应列宽")],["col-even",tr("均分列宽")],
    ["col-asc",tr("按列升序，保留首行")],["col-desc",tr("按列降序，保留首行")],
    ["col-asc-all",tr("按列升序，包含首行")],["col-desc-all",tr("按列降序，包含首行")],
    ["table-fill-down",tr("向下填充"),undefined,cells],["table-fill-right",tr("向右填充"),undefined,cells],
    ["table-fit-both",tr("适应表格内容")],["table-reset",tr("清除表格格式")],
  ]);
  add(tr("路径"),[
    ["path-edit",tr("编辑顶点"),undefined,board],["path-insert",tr("插入顶点"),"I Insert"],["path-convert",tr("切换直线与曲线")],
    ["path-finish",tr("完成路径或插入中点"),"Enter"],["path-close",tr("闭合路径")],["path-cancel",tr("取消路径操作"),"Escape"],
  ],path);
  add(tr("图片"),[
    ["image-ratio",tr("锁定或解锁比例")],["image-restore",tr("恢复原始比例")],["image-shadow",tr("切换图片阴影")],["image-rotate",tr("旋转 90°")],
  ]);
  add(tr("手写"),[
    ...inkButtons.map(tool=>["ink-"+tool,inkOptions[tool].name] as const),["ink-thin",tr("细笔触")],["ink-thick",tr("粗笔触")],
    ["ink-finger",tr("手指书写")],...inkColors.map(([name,color])=>["ink-swatch-"+color.slice(1),tr("笔色 · ")+name] as const),
  ]);
  add(tr("便签"),paperColors.map(([name,color])=>[paperControlId(color),tr("纸色 · ")+name] as const));
  return commands;
}

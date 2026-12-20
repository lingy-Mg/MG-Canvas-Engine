import {inkColors} from "./ink-palette.ts";

/** The document can only request a named workbench entry. The platform still
 * owns file pickers, export options, clipboard access and sharing consent. */
export const hostActions={
  "file.save":["save","保存当前画板"],
  "desktop.open":["desktop-open","在桌面打开工程文件"],
  "desktop.saveAs":["desktop-save-as","在桌面另存为"],
  "export.svg":["mind-export-svg","导出脑图 SVG"],
  "export.pdf":["mind-export-pdf","导出脑图 PDF"],
  "export.pptx":["mind-export-pptx","导出脑图 PowerPoint"],
  "selection.duplicate":["duplicate","用工作台复制所选对象"],
  "selection.edit":["edit","编辑所选文字、节点或单元格"],
  "selection.convertText":["convert-text","转换所选文字或切换便签纸色"],
  "selection.convertMarkdown":["convert-markdown","原位转换所选脑图或 Markdown 文档"],
  "clipboard.cut":["cut","剪切当前选区"],
  "clipboard.branch":["copy-markdown","复制所选对象或分支为 Markdown"],
  "view.showAll":["layer-show-all","显示本窗口所有隐藏图层"],
  "view.section":["select-section-contents","选择当前区域内的对象"],
  "layout.downstream":["layout-downstream","预览后续节点排列"],
  "timeline.add":["mind-add-time","在所选时间轴新增时间点"],
  "notes.selection":["tool-element-notes","打开所选元素的备注"],
  "notes.panel":["board-notes","打开画板备注"],
  "tool.text":["tool-text","无底色文字工具"],
  "export.png":["project-export-png","导出 PNG"],
  "export.html":["project-export-html","导出 HTML"],
  "export.project":["project-export","导出工程包"],
  "export.editable":["project-export-editable","导出可编辑工程"],
  "export.markdown":["project-export-markdown","导出 Markdown"],
  "import.project":["project-open","打开其他工程"],
  "import.mindmap":["mind-import-file","导入脑图"],
  "import.markdown":["import-markdown","导入 Markdown"],
  "import.image":["tool-image","选择图片"],
  "attachment.save":["attachment","另存所选附件"],
  "clipboard.copy":["copy","复制当前选区"],
  "clipboard.paste":["paste","粘贴剪贴板内容"],
  "clipboard.markdown":["copy-board-markdown","复制画板为 Markdown"],
  "share.panel":["desktop-share","打开桌面共享面板"],
  "history.undo":["undo","撤销上一次编辑"],
  "history.redo":["redo","重做上一次编辑"],
  "view.fit":["fit","适应画板"],
  "view.reset":["zoom-reset","恢复实际大小"],
  "view.in":["zoom-in","放大"],
  "view.out":["zoom-out","缩小"],
  "tool.select":["tool-select","选择工具"],
  "tool.pan":["tool-hand","平移工具"],
  "tool.link":["tool-connect","连线工具"],
  "tool.path":["tool-path","路径工具"],
  "tool.ink":["tool-ink","手写工具"],
  "ink.pen":["ink-pen","普通笔"],
  "ink.thin":["ink-thin","细笔触"],
  "ink.thick":["ink-thick","粗笔触"],
  ...Object.fromEntries(inkColors.map(([name,hex])=>["ink."+hex.slice(1),["ink-swatch-"+hex.slice(1),"笔色 · "+name] as const])),
  "tool.map":["tool-mind","脑图工具"],
  "tool.table":["tool-table","表格工具"],
  "tool.section":["tool-section","区域工具"],
  "tool.sticky":["tool-sticky","便签工具"],
  "tool.document":["tool-document","文档工具"]
} as const;
export type HostRequest={action:string;caption:string;attachment?:string};
export function hostRequest(name:string,attachment?:string):HostRequest{
  if(!Object.hasOwn(hostActions,name))throw new Error("未知工作台操作 · "+name);
  const [action,caption]=hostActions[name as keyof typeof hostActions];
  if((action==="attachment")!==!!attachment)throw new Error("另存附件需要指定附件");
  return {action,caption,attachment};
}

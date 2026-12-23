import {localized,subscribeLanguage,tr} from "./i18n.ts";
import type {CanvasBackground} from "../platform/theme.ts";
import {drawingThemes} from "../renderers/drawing-theme.ts";

export type SettingsSurface="windows"|"offline"|"native"|"web"|"android";

export const themes=localized(()=>([["light",tr("浅色"),"sun"],["dark",tr("深色"),"moon"],["system",tr("跟随系统"),"display"]] as const));
export const noteStyles=localized(()=>([["margin",tr("无框旁注")],["card",tr("悬浮卡片")]] as const));
export type NoteStyle=typeof noteStyles[number][0];
export const backgrounds=localized(()=>([
  ["none",tr("空白")],["dots",tr("点阵")],["grid",tr("方格")],["lines",tr("横线")],["cross",tr("十字")],["isometric",tr("等距网格")],
] as const satisfies readonly (readonly [CanvasBackground,string])[]));

const catalog=localized(()=>([
  {id:"canvas",title:tr("画布"),icon:"display",groups:[
    {title:tr("外观"),items:[
      {id:"dock",label:tr("自定义界面"),terms:"底栏 工具栏 工具条 隐藏 显示工具 方案 精简 工具名称 快捷键提示 布局 菜单 面板 toolbar dock layout interface",only:["windows","offline"]},
      {id:"theme",label:tr("主题"),terms:"浅色 深色 跟随系统 外观跟随系统 明暗 亮色 暗色 夜间 颜色 配色 light dark system theme"},
      {id:"language",label:tr("界面语言"),terms:"界面语言 简体中文 英语 英文 中英 language english chinese"},
    ]},
    {title:tr("备注样式"),items:[
      {id:"noteStyle",label:tr("备注样式"),terms:"无框旁注 悬浮卡片 备注显示 行内编辑 note style inline floating card"},
    ]},
    {title:tr("绘图风格"),items:[
      {id:"drawingTheme",label:tr("绘图风格"),terms:"画板主题 手绘风格 手写字 方角 商务 线条 排线 草图 速写 行楷 钢笔 Fine Line Blue Manuscript Excalidraw Monochrome Color Blocks Soft Pastels Pen Wash Highlighter "+drawingThemes.map(t=>t.label+" "+t.id).join(" "),
        hint:tr("风格随当前画板保存。表格、甘特图和编程控件保持原样。")},
    ]},
    {title:tr("画布背景"),items:[
      {id:"background",label:tr("画布背景"),terms:backgrounds.flat().join(" ")+" 无效果 空背景 空白背景 无背景 无图案 纯色 显示画布点阵 点格 格点 网点 方格纸 横格 线条 十字架 三角 等轴测 背景图案",
        hint:tr("背景图案仅在编辑时显示，不随画板导出。")},
      {id:"gridSnap",label:tr("网格对齐"),terms:"网格吸附 对齐到网格 snap grid 格距",hint:tr("放置、移动和调整大小时，优先对齐可见网格。横线只对齐上下位置，空白时暂停。")},
    ]},
    {title:tr("分组隔离"),items:[
      {id:"groupClick",label:tr("双击分组时"),terms:"进入隔离 直接选中元素 保留全画布 编辑分组 group isolation"},
      {id:"outsideOpacity",label:tr("组外不透明度"),terms:"隔离 淡化 透明度 opacity"},
    ]},
    {title:tr("画布操作"),items:[
      {id:"dock",label:tr("自定义底部工具栏"),terms:"底栏 工具条 隐藏 显示工具 方案 精简 工具名称 快捷键提示 toolbar dock",only:["web","android","native"]},
      {id:"navigation",label:tr("显示选择和平移工具"),terms:"底栏 导航 手指",only:["android"]},
      {id:"wheel",label:tr("滚动行为"),terms:"鼠标 滚轮 触摸板 触控板 平移画布 缩放画布 捏合 zoom",hint:tr("捏合或按住 Ctrl 滚动始终缩放画布。")},
      {id:"smoothZoom",label:tr("平滑缩放"),terms:"缩放 平滑 滚轮 捏合 缓动 zoom",hint:tr("滚轮、触摸板和缩放按钮逐渐改变倍率。减少动效时暂停。")},
      {id:"snap",label:tr("拖动吸附"),terms:"拖拽 对齐 等距 间距 等宽 等高 尺寸 辅助线 边缘 中心线 shift alt option",hint:tr("移动时对齐或等距，拖边柄和角点时匹配宽高。移动时按住 Shift 只吸附中心线，按住 Alt 暂停吸附。")},
      {id:"avoidance",label:tr("对象自动避让"),terms:"碰撞 防重叠 挤开 膨胀 留白",hint:tr("移动、放大或展开内容时，附近的对象会平滑让开。锁定对象保持原位。")},
      {id:"placement",label:tr("放置预览"),terms:"浅淡 标准 清晰 关闭 透明度",hint:tr("调整新元素跟随指针移动时的预览效果。")},
    ]},
    {title:tr("显示与性能"),items:[
      {id:"motion",label:tr("减少编辑动效"),terms:"动画 过渡 重排 减少动态效果 motion",hint:tr("跳过元素和脑图的过渡动画。关闭时跟随系统。")},
      {id:"performance",label:tr("帧率调试"),terms:"最大帧率 限帧 刷新率 FPS 30 60 120 140 170 无限制",hint:tr("显示近 6 秒最低帧率，开启后可设置最大帧率。")},
    ]},
  ]},
  {id:"creation",title:tr("创作与输入"),icon:"ink-pen",groups:[
    {title:tr("新建元素"),items:[
      {id:"doubleClick",label:tr("双击画布空白处"),terms:"双击空白 创建文本 创建便签 文字",hint:tr("在选择模式下，双击后直接输入。")},
      {id:"keepEmpty",label:tr("保留空白文本框"),terms:"便签 空框 空白文字",hint:tr("新建文字或便签后，即使没有输入也保留空框。")},
      {id:"defaultFont",label:tr("全局默认字体"),terms:"常用字体 黑体 宋体 楷体 微软雅黑 系统字体 本机字体 组件 跟随 font"},
      {id:"styles",label:tr("全局默认样式"),terms:"默认值 样式恢复 恢复内置样式 保存所选元素 形状 文字 便签 文档 表格 连线 脑图 画笔"},
    ]},
    {title:tr("高级功能"),items:[
      {id:"programming",label:tr("可编程控件"),terms:"编程 高级 组件 控件 开发工作台 脚本 JS TS 变量",hint:tr("启用控件、脚本和数据联动。关闭后保留画板内容，素材库仍可使用。")},
    ]},
    {title:tr("输入工具"),items:[
      {id:"shortcuts",label:tr("快捷键"),terms:"自定义 键盘 热键 按键 shortcut"},
      {id:"pressure",label:tr("手写压感曲线"),terms:"笔压 压力 手写笔 压感笔 触控笔 笔迹 试写 等宽 轻压 重压"},
      {id:"latex",label:tr("LaTeX 公式"),terms:"Markdown 数学 化学式 排版 扩展包 MathJax"},
    ]},
  ]},
  {id:"project",title:tr("工程与启动"),icon:"file",windowsOnly:true,groups:[
    {title:tr("打开工程"),items:[
      {id:"startup",label:tr("启动时"),terms:"新建空白画板 打开上次使用的工程 最近"},
      {id:"openMode",label:tr("打开不同工程时"),terms:"新窗口 复用当前窗口 多窗口"},
      {id:"watchExternalChanges",label:tr("监听外部文件变化"),terms:"工程 修改 自动同步 更新 监控 通知"},
    ]},
    {title:tr("系统托盘"),items:[
      {id:"prewarm",label:tr("后台预热"),terms:"快速启动 常驻 驻留 退出 关闭窗口 空画板 内存 开机自启 自动预热"},
      {id:"startAtLogin",label:tr("开机自动预热"),terms:"登录 Windows 自启动 开机自启 随系统启动"},
    ]},
    {title:tr("资源管理器"),items:[
      {id:"icons",label:tr("工程文件图标"),terms:"品牌笑脸 橙色分支 MG 文件签 ico"},
      {id:"thumbnails",label:tr("显示画板缩略图"),terms:"文件预览 大图标"},
    ]},
  ]},
  {id:"save",title:tr("保存与恢复"),icon:"save",windowsOnly:true,groups:[
    {title:tr("自动保存"),items:[
      {id:"saveMode",label:tr("未命名画板保存位置"),terms:"自动保存到桌面 询问保存位置 路径 关闭 文件名 首节点"},
    ]},
    {title:tr("恢复未命名画板"),items:[
      {id:"drafts",label:tr("恢复草稿"),terms:"恢复文件 异常退出 找回"},
    ]},
  ]},
  {id:"share",title:tr("共享"),icon:"people",windowsOnly:true,groups:[
    {title:tr("加入共享"),items:[
      {id:"name",label:tr("默认名称"),terms:"多人 协作 昵称 共享名称 用户名 名字"},
    ]},
  ]},
] as const));

export type SettingsPage=typeof catalog[number]["id"]|"system";
export type Setting=typeof catalog[number]["groups"][number]["items"][number];

const normalize=(text:string)=>text.normalize("NFKC").toLowerCase();

function buildCatalog(surface:SettingsSurface){
  const pages=catalog.filter(page=>!("windowsOnly" in page)||surface==="windows");
  return pages.map(page=>{
    const groups=page.groups.map(group=>{
      const available=group.items.filter(item=>!("only" in item)||item.only.some(mode=>mode===surface));
      return {...group,items:available};
    });
    return {...page,groups};
  });
}

type Catalog=Array<{id:SettingsPage;title:string;icon:typeof catalog[number]["icon"];groups:Array<{title:string;items:Setting[]}>}>;
const indexes=new Map<SettingsSurface,Catalog>();
// UI items are replaced on language changes. No string normalization or
// search index allocation is needed until the user enters a query.
const searchText=new WeakMap<Setting,string>();
subscribeLanguage(()=>indexes.clear());

/** Android can reopen the sheet frequently. Reuse the same searchable items and stable props. */
export function settingsFor(surface:SettingsSurface){
  let pages=indexes.get(surface);
  if(!pages){pages=buildCatalog(surface);indexes.set(surface,pages);}
  return pages;
}

// Reuse the same controls and preference keys. Search always uses the full
// catalog, including settings omitted from the small set of common choices.
export function commonSettings(all:Catalog,draftsOnly=false):Catalog{
  const items=all.flatMap(page=>page.groups.flatMap(group=>group.items));
  const pages:Catalog=[];
  function add(id:SettingsPage,title:string,icon:Catalog[number]["icon"],keys:Setting["id"][]){
    const fields=keys.flatMap(key=>items.filter(item=>item.id===key));
    if(fields.length)pages.push({id,title,icon,groups:[{title,items:fields}]});
  }
  if(draftsOnly)add("save",tr("恢复未命名画板"),"save",["drafts"]);
  else{
    add("canvas",tr("画布操作"),"display",["wheel","smoothZoom","snap","avoidance","placement","motion"]);
    add("creation",tr("文字与按键"),"ink-pen",["doubleClick","keepEmpty","shortcuts"]);
    add("project",tr("文件与启动"),"file",["startup","openMode","watchExternalChanges","saveMode"]);
    add("system",tr("Windows 集成"),"display",["prewarm","startAtLogin","icons","thumbnails"]);
  }
  return pages;
}

export function visibleSettings(catalog:Catalog,active:SettingsPage|undefined,query:string){
  const words=normalize(query).trim().split(/\s+/).filter(Boolean);
  const pages=new Set<SettingsPage>(),groups=new Set<Catalog[number]["groups"][number]>(),items=new Set<Setting["id"]>();
  for(const page of catalog){
    if(!words.length&&page.id!==active)continue;
    for(const group of page.groups)for(const item of group.items){
      if(words.length){
        let index=searchText.get(item);
        if(index===undefined){
          const hint="hint" in item?item.hint:"";
          index=normalize([page.title,group.title,item.label,item.terms,hint].join(" ")).replace(/\s/g,"");
          searchText.set(item,index);
        }
        if(!words.every(word=>index.includes(word)))continue;
      }
      items.add(item.id);
      groups.add(group);
      pages.add(page.id);
    }
  }
  return {pages,groups,items};
}

import {localized,subscribeLanguage,tr} from "./i18n.ts";
import type {CanvasBackground} from "../platform/theme.ts";
import {drawingThemes} from "../renderers/drawing-theme.ts";

export type SettingsSurface="windows"|"mac"|"offline"|"native"|"web"|"android";

export const themes=localized(()=>([["light",tr("浅色"),"sun"],["dark",tr("深色"),"moon"],["system",tr("跟随系统"),"display"]] as const));
export const dockStyles=localized(()=>([["icons",tr("纯图标")],["classic",tr("经典图文")]] as const));
export const noteStyles=localized(()=>([["margin",tr("无框旁注")],["card",tr("悬浮卡片")]] as const));
export type NoteStyle=typeof noteStyles[number][0];
export const backgrounds=localized(()=>([
  ["none",tr("空白")],["dots",tr("点阵")],["grid",tr("方格")],["lines",tr("横线")],["cross",tr("十字")],["isometric",tr("等距网格")],
] as const satisfies readonly (readonly [CanvasBackground,string])[]));

const externalWatch=()=>({id:"watchExternalChanges",label:tr("监听外部文件变化"),terms:"工程 修改 自动同步 更新 监控 通知"} as const);
const updateSettings=(...only:SettingsSurface[])=>({title:tr("版本"),items:[
  {id:"softwareUpdate",only,label:tr("软件更新"),terms:"软件更新 自动更新 检查更新 下载 安装 新版本 GitHub software updates automatic update check version"},
]} as const);
const catalog=localized(()=>([
  {id:"appearance",title:tr("常用设置"),short:tr("常用"),summary:tr("主题、语言与音效"),icon:"display",groups:[
    {title:tr("主题"),items:[
      {id:"theme",label:tr("主题"),terms:"界面外观 浅色 深色 跟随系统 外观跟随系统 明暗 亮色 暗色 夜间 颜色 配色 light dark system theme appearance"},
    ]},
    {title:tr("工具栏风格"),items:[
      {id:"dockStyle",label:tr("工具栏风格"),terms:"工具栏 底栏 工具条 纯图标 经典图文 新版 旧版 样式 名称 toolbar dock style icons classic labels"},
    ]},
    {title:tr("工作台"),items:[
      {id:"language",label:tr("界面语言"),terms:"界面语言 简体中文 英语 英文 中英 language english chinese"},
      {id:"sounds",label:tr("画布音效"),terms:"调整音效 adjust sounds 声音 音量 静音 试听 轻木 水滴 风铃 像素 音效丰富度 极简 轻量 丰富 完整 逐项设置 放置 移除 删除 编辑 子主题 同级主题 纸笔音效 纸笔音量 手写摩擦声 书写声 笔触声 橡皮擦声 擦除声 eraser erasing paper sounds sound audio volume mute wood bubble chime pixel minimal light rich full individual pen on paper handwriting"},
      {id:"dock",label:tr("自定义界面"),terms:"底栏 工具栏 工具条 隐藏 显示工具 方案 精简 工具名称 快捷键提示 布局 菜单 面板 toolbar dock layout interface",only:["windows","offline","mac"]},
      {id:"dock",label:tr("自定义底部工具栏"),terms:"底栏 工具条 隐藏 显示工具 方案 精简 工具名称 快捷键提示 toolbar dock",only:["web","android","native"]},
      {id:"navigation",label:tr("显示选择和平移工具"),terms:"底栏 导航 手指",only:["android"]},
    ]},
    {title:tr("备注样式"),items:[
      {id:"noteStyle",label:tr("备注样式"),terms:"无框旁注 悬浮卡片 备注显示 行内编辑 note style inline floating card"},
    ]},
    updateSettings("android"),
  ]},
  {id:"canvas",title:tr("画布样式"),short:tr("画布"),summary:tr("背景、网格与绘图"),icon:"shapes",groups:[
    {title:tr("画布背景"),items:[
      {id:"background",label:tr("画布背景"),terms:backgrounds.flat().join(" ")+" 无效果 空背景 空白背景 无背景 无图案 纯色 显示画布点阵 点格 格点 网点 方格纸 横格 线条 十字架 三角 等轴测 背景图案",
        hint:tr("导出 PNG 时可选择保留当前背景图案。")},
      {id:"gridSnap",label:tr("网格对齐"),terms:"网格吸附 对齐到网格 snap grid 格距",hint:tr("放置、移动和调整大小时，优先对齐可见网格。横线只对齐上下位置，空白时暂停。")},
      {id:"surface",label:tr("背景色与纹理"),terms:"画布背景色 底色 画布颜色 跟随主题 自选颜色 自定义颜色 自定义选色 自定义背景色 色板 选色器 纸色 纸质 纸张 纸纤维 水彩纸 牛皮纸 亚麻 细砂 背景纹理 贴图 图片 平铺 背景图 background color colour custom theme hex paper watercolor kraft linen grain texture tile image"},
    ]},
    {title:tr("绘图风格"),items:[
      {id:"drawingTheme",label:tr("绘图风格"),terms:"画板主题 手绘风格 手写字 方角 商务 线条 排线 草图 速写 行楷 钢笔 Fine Line Blue Manuscript Excalidraw Monochrome Color Blocks Soft Pastels Pen Wash Highlighter "+drawingThemes.map(t=>t.label+" "+t.id).join(" "),
        hint:tr("风格随当前画板保存。表格、甘特图和交互控件保持原样。")},
    ]},
  ]},
  {id:"interaction",title:tr("操作与性能"),short:tr("操作"),summary:tr("缩放、吸附与动效"),icon:"sliders",groups:[
    {title:tr("平移与缩放"),items:[
      {id:"wheel",label:tr("滚动行为"),terms:"鼠标 滚轮 触摸板 触控板 平移画布 缩放画布 捏合 zoom",hint:tr("捏合或按住 Ctrl 滚动始终缩放画布。")},
      {id:"smoothZoom",label:tr("平滑缩放"),terms:"缩放 平滑 滚轮 捏合 缓动 zoom",hint:tr("滚轮、触摸板和缩放按钮逐渐改变倍率。减少动效时暂停。")},
    ]},
    {title:tr("移动与放置"),items:[
      {id:"snap",label:tr("拖动吸附"),terms:"拖拽 对齐 等距 间距 等宽 等高 尺寸 辅助线 边缘 中心线 shift alt option",hint:tr("移动时对齐或等距，拖边柄和角点时匹配宽高。移动时按住 Shift 只吸附中心线，按住 Alt 暂停吸附。")},
      {id:"avoidance",label:tr("对象自动避让"),terms:"碰撞 防重叠 挤开 膨胀 留白",hint:tr("移动、放大或展开内容时，附近的对象会平滑让开。锁定对象保持原位。")},
      {id:"placement",label:tr("放置预览"),terms:"浅淡 标准 清晰 关闭 透明度",hint:tr("调整新元素跟随指针移动时的预览效果。")},
    ]},
    {title:tr("连线"),items:[
      {id:"deleteConnectedLines",label:tr("删除对象时一并删除连线"),terms:"连线 连接线 箭头 跟随删除 落单 悬空 断开 解绑 delete connectors dangling lines",
        hint:tr("连线两端都已绑定时，删除任一端的对象会同时删除连线。关闭后保留连线并解除对应绑定。")},
    ]},
    {title:tr("显示与性能"),items:[
      {id:"motion",label:tr("减少编辑动效"),terms:"减少动画 过渡 重排 减少动态效果 motion",hint:tr("跳过界面和画布的过渡动画，暂停动图自动播放。关闭时跟随系统。")},
      {id:"performance",label:tr("帧率调试"),terms:"最大帧率 限帧 刷新率 卡顿 掉帧 FPS 30 60 120 140 170 无限制",hint:tr("查看近 6 秒的帧率曲线和最慢帧耗时，可设置最大帧率。")},
    ]},
  ]},
  {id:"selection",title:tr("选择与分组"),short:tr("选择"),summary:tr("框选、流程图与隔离"),icon:"select",groups:[
    {title:tr("选择与创建"),items:[
      {id:"marquee",label:tr("框选判定"),terms:"相交选中 完全包含 中心点包含 按拖动方向判定 框选 CAD marquee crossing enclosure center direction",hint:tr("按方向框选时，向右拖用蓝色实线框，须完整框住。向左拖用绿色虚线框，相交即选中。")},
      {id:"flowDirection",label:tr("流程图创建方向"),terms:"鼠标朝向 后续节点 下游 Tab flowchart pointer",hint:tr("按 Tab 创建后续节点时，选「默认」优先向右创建，选「鼠标朝向」优先朝指针所在的一侧创建。")},
    ]},
    {title:tr("分组隔离"),items:[
      {id:"groupClick",label:tr("双击分组时"),terms:"进入隔离 直接选中元素 保留全画布 编辑分组 group isolation"},
      {id:"outsideOpacity",label:tr("组外不透明度"),terms:"隔离 淡化 透明度 opacity"},
    ]},
  ]},
  {id:"creation",title:tr("创作与输入"),short:tr("创作"),summary:tr("字体、快捷键与手写"),icon:"ink-pen",groups:[
    {title:tr("新建元素"),items:[
      {id:"doubleClick",label:tr("双击画布空白处"),terms:"双击空白 创建文本 创建便签 文字",hint:tr("在选择模式下，双击后直接输入。")},
      {id:"keepEmpty",label:tr("保留空白文本框"),terms:"便签 空框 空白文字",hint:tr("新建文字或便签后，即使没有输入也保留空框。")},
      {id:"defaultFont",label:tr("全局默认字体"),terms:"常用字体 黑体 宋体 楷体 微软雅黑 系统字体 本机字体 组件 跟随 font"},
      {id:"styles",label:tr("全局默认样式"),terms:"默认值 样式恢复 恢复内置样式 保存所选元素 形状 文字 便签 文档 表格 连线 脑图 画笔"},
    ]},
    {title:tr("高级功能"),items:[
      {id:"programming",label:tr("原型设计"),terms:"图形 外框 编程 高级 组件 控件 开发工作台 脚本 JS TS 变量",hint:tr("启用原型图形、控件、脚本和数据联动。关闭后保留画板内容，素材库仍可使用。")},
    ]},
    {title:tr("输入工具"),items:[
      {id:"shortcuts",label:tr("快捷键"),terms:"自定义 键盘 热键 按键 shortcut"},
      {id:"pressure",label:tr("手写压感曲线"),terms:"笔压 压力 手写笔 压感笔 触控笔 笔迹 试写 等宽 轻压 重压"},
      {id:"latex",label:tr("LaTeX 公式"),terms:"Markdown 数学 化学式 排版 扩展包 MathJax"},
    ]},
  ]},
  {id:"project",title:tr("工程与启动"),short:tr("工程"),summary:tr("窗口、托盘与文件图标"),icon:"file",windowsOnly:true,groups:[
    {title:tr("打开工程"),items:[
      {id:"startup",label:tr("启动时"),terms:"最近的临时笔记或空白画板 打开上次使用的工程 最近"},
      {id:"openMode",label:tr("打开不同工程时"),terms:"新窗口 复用当前窗口 多窗口"},
      externalWatch(),
    ]},
    {title:tr("重新打开时"),fold:tr("画布视野、窗口大小与位置"),items:[
      {id:"boardView",label:tr("画布位置与缩放"),hint:tr("写入画板后，其他人也能从这个视图打开。"),terms:"跟随文件 本机 适配全部 画布视野 画布视图 board view"},
      {id:"windowSize",label:tr("窗口大小"),hint:tr("包括最大化状态。窗口设置只保存在本机。"),terms:"最大化 全局共享 按文件"},
      {id:"windowPosition",label:tr("窗口位置"),hint:tr("显示器断开时，窗口会移回可用屏幕。"),terms:"多显示器 全局共享 按文件"},
    ]},
    {title:tr("桌面嵌入"),items:[
      {id:"desktopDock",only:["windows"],label:tr("桌面嵌入时自动停靠"),hint:tr("移动或调整大小时靠近屏幕边缘自动吸附，拖远即可解除。"),terms:"嵌入桌面 画板窗口 贴边 吸附 自动停靠 desktop auto dock snap"},
    ]},
    {title:tr("系统托盘"),macTitle:tr("后台与登录"),items:[
      {id:"prewarm",only:["windows","mac"],label:tr("后台预热"),terms:"快速启动 常驻 驻留 退出 关闭窗口 空画板 内存 开机自启 自动预热"},
      {id:"startAtLogin",only:["windows"],label:tr("开机自动预热"),terms:"登录 Windows 自启动 开机自启 随系统启动"},
      {id:"startAtLogin",only:["mac"],label:tr("登录时自动预热"),terms:"登录项 自动启动 开机自启 随系统启动 Login Items"},
    ]},
    updateSettings("windows","mac"),
    {title:tr("资源管理器"),macTitle:tr("访达与快速查看"),items:[
      {id:"icons",only:["windows"],label:tr("工程文件图标"),terms:"品牌笑脸 橙色分支 MG 文件签 ico"},
      {id:"thumbnails",only:["windows"],label:tr("显示画板缩略图"),terms:"文件预览 大图标"},
      {id:"thumbnails",only:["mac"],label:tr("显示画板缩略图"),terms:"文件预览 大图标 Quick Look Finder 空格键"},
    ]},
  ]},
  {id:"save",title:tr("保存与恢复"),short:tr("保存"),summary:tr("自动保存与草稿"),icon:"save",windowsOnly:true,groups:[
    {title:tr("附件"),items:[
      {id:"attachmentMode",label:tr("添加附件时"),terms:"附加 引用 内嵌 外部文件 附件 link embed attachment"},
    ]},
    {title:tr("自动保存"),items:[
      {id:"saveMode",label:tr("未命名画板保存位置"),terms:"临时笔记 保存在应用内 自动保存到桌面 询问保存位置 路径 关闭 文件名 首节点 间隔 自动写回 自动保存位置 目录 选择文件夹 自定义 恢复默认 迁移"},
    ]},
    {title:tr("恢复未命名画板"),items:[
      {id:"drafts",label:tr("恢复草稿"),terms:"恢复文件 异常退出 找回 回收站 历史版本 备份 临时笔记"},
    ]},
  ]},
  {id:"share",title:tr("共享"),short:tr("共享"),summary:tr("名称与共享管理"),icon:"people",groups:[
    {title:tr("加入共享"),items:[
      {id:"name",label:tr("默认名称"),only:["windows","mac","android"],terms:"多人 协作 昵称 共享名称 用户名 名字 管理共享 共享管理 manage sharing"},
    ]},
  ]},
] as const));

export type SettingsPage=typeof catalog[number]["id"];
export type Setting=typeof catalog[number]["groups"][number]["items"][number];

const normalize=(text:string)=>text.normalize("NFKC").toLowerCase();

function buildCatalog(surface:SettingsSurface,updates:boolean){
  const pages=catalog.filter(page=>!("windowsOnly" in page)||surface==="windows"||surface==="mac");
  return pages.map(page=>{
    const groups=page.groups.map(group=>{
      const available=group.items.filter(item=>(item.id!=="softwareUpdate"||updates)&&
        (!("only" in item)||item.only.some(mode=>mode===surface)));
      // The search index is cached per item and includes its group title.
      if(surface==="mac"&&"macTitle" in group)
        return {...group,title:group.macTitle,items:available.map(item=>({...item}))};
      return {...group,items:available};
    });
    const summary=surface==="mac"&&page.id==="project"?tr("窗口、登录与快速查看"):page.summary;
    return {...page,summary,groups:groups.filter(group=>group.items.length)};
  }).filter(page=>page.groups.length);
}

export type SettingsGroup={title:string;fold?:string;items:Setting[]};
type Catalog=Array<{id:SettingsPage;title:string;short:string;summary:string;icon:typeof catalog[number]["icon"];groups:SettingsGroup[]}>;
const indexes=new Map<string,Catalog>();
// UI items are replaced on language changes. No string normalization or
// search index allocation is needed until the user enters a query.
const searchText=new WeakMap<Setting,string>();
subscribeLanguage(()=>indexes.clear());

/** Android can reopen the sheet frequently. Reuse the same searchable items and stable props. */
export function settingsFor(surface:SettingsSurface,updates=false){
  const key=updates?surface+"-updates":surface;
  let pages=indexes.get(key);
  if(!pages){pages=buildCatalog(surface,updates);indexes.set(key,pages);}
  return pages;
}

// Filter the platform catalog first. Lite must never acquire a desktop-only control.
function subset(all:Catalog,ids:Setting["id"][]):Catalog{
  return all.map(page=>({...page,groups:page.groups
    .map(group=>({...group,items:group.items.filter(item=>ids.includes(item.id))}))
    .filter(group=>group.items.length)})).filter(page=>page.groups.length);
}
export function quickSettingsFor(surface:SettingsSurface,updates=false){
  return subset(settingsFor(surface,updates),["theme","dockStyle","language","sounds","background","surface","deleteConnectedLines","motion","boardView","windowSize","windowPosition","desktopDock","softwareUpdate"])
    .flatMap(page=>page.groups);
}
export function recoverySettings(all:Catalog):Catalog{
  return subset(all,["drafts"]).map(page=>({...page,title:tr("恢复未命名画板")}));
}

export function visibleSettings(catalog:Catalog,active:SettingsPage|undefined,query:string){
  const words=normalize(query).trim().split(/\s+/).filter(Boolean);
  const pages=new Set<SettingsPage>(),groups=new Set<SettingsGroup>(),items=new Set<Setting["id"]>();
  const matches=new Map<SettingsPage,Setting["id"][]>();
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
      if(!matches.has(page.id))matches.set(page.id,[]);
      matches.get(page.id)!.push(item.id);
      items.add(item.id);
      groups.add(group);
      pages.add(page.id);
    }
  }
  return {pages,groups,items,matches};
}

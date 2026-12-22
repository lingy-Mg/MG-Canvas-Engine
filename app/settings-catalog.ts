import type {CanvasBackground} from "../platform/theme.ts";
import {drawingThemes} from "../renderers/drawing-theme.ts";

export type SettingsSurface="windows"|"native"|"web"|"android";

export const themes=[["light","浅色","sun"],["dark","深色","moon"],["system","跟随系统","display"]] as const;
export const backgrounds=[
  ["none","空白"],["dots","点阵"],["grid","方格"],["lines","横线"],["cross","十字"],["isometric","等距网格"],
] as const satisfies readonly (readonly [CanvasBackground,string])[];

const catalog=[
  {id:"canvas",title:"画布",icon:"display",groups:[
    {title:"外观",items:[
      {id:"theme",label:"主题",terms:"浅色 深色 跟随系统 外观跟随系统 明暗 亮色 暗色 夜间 颜色 配色 light dark system theme"},
    ]},
    {title:"绘图风格",items:[
      {id:"drawingTheme",label:"绘图风格",terms:"画板主题 手绘风格 线条 排线 草图 Excalidraw "+drawingThemes.map(t=>t.label+" "+t.id).join(" "),
        hint:"风格随当前画板保存。表格、甘特图和编程控件保持原样。"},
    ]},
    {title:"画布背景",items:[
      {id:"background",label:"画布背景",terms:backgrounds.flat().join(" ")+" 无效果 空背景 空白背景 无背景 无图案 纯色 显示画布点阵 点格 格点 网点 方格纸 横格 线条 十字架 三角 等轴测 背景图案",
        hint:"背景图案仅在编辑时显示，不随画板导出。"},
      {id:"gridSnap",label:"网格对齐",terms:"网格吸附 对齐到网格 snap grid 格距",hint:"放置、移动和调整大小时，优先对齐可见网格。横线只对齐上下位置，空白时暂停。"},
    ]},
    {title:"画布操作",items:[
      {id:"dock",label:"自定义底部工具栏",terms:"底栏 工具条 隐藏 显示工具 方案 精简 工具名称 快捷键提示 toolbar dock"},
      {id:"navigation",label:"显示选择和平移工具",terms:"底栏 导航 手指",only:["android"]},
      {id:"wheel",label:"滚动行为",terms:"鼠标 滚轮 触摸板 触控板 平移画布 缩放画布 捏合 zoom",hint:"捏合或按住 Ctrl 滚动始终缩放画布。"},
      {id:"smoothZoom",label:"平滑缩放",terms:"缩放 平滑 滚轮 捏合 缓动 zoom",hint:"滚轮、触摸板和缩放按钮逐渐改变倍率。减少动效时暂停。"},
      {id:"snap",label:"拖动吸附",terms:"拖拽 对齐 等距 间距 等宽 等高 尺寸 辅助线 边缘 中心线 shift alt option",hint:"移动时对齐或等距，拖边柄和角点时匹配宽高。移动时按住 Shift 只吸附中心线，按住 Alt 暂停吸附。"},
      {id:"avoidance",label:"对象自动避让",terms:"碰撞 防重叠 挤开 膨胀 留白",hint:"移动、放大或展开内容时，附近的对象会平滑让开。锁定对象保持原位。"},
      {id:"placement",label:"放置预览",terms:"浅淡 标准 清晰 关闭 透明度",hint:"调整新元素跟随指针移动时的预览效果。"},
    ]},
    {title:"显示与性能",items:[
      {id:"motion",label:"减少编辑动效",terms:"动画 过渡 重排 减少动态效果 motion",hint:"跳过元素和脑图的过渡动画。关闭时跟随系统。"},
      {id:"performance",label:"帧率调试",terms:"最大帧率 限帧 刷新率 FPS 30 60 120 140 170 无限制",hint:"显示近 6 秒最低帧率，开启后可设置最大帧率。"},
    ]},
  ]},
  {id:"creation",title:"创作与输入",icon:"ink-pen",groups:[
    {title:"新建元素",items:[
      {id:"doubleClick",label:"双击画布空白处",terms:"双击空白 创建文本 创建便签 文字",hint:"在选择模式下，双击后直接输入。"},
      {id:"keepEmpty",label:"保留空白文本框",terms:"便签 空框 空白文字",hint:"新建文字或便签后，即使没有输入也保留空框。"},
      {id:"defaultFont",label:"全局默认字体",terms:"常用字体 黑体 宋体 楷体 微软雅黑 系统字体 本机字体 组件 跟随 font"},
      {id:"styles",label:"全局默认样式",terms:"默认值 样式恢复 恢复内置样式 保存所选元素 形状 文字 便签 文档 表格 连线 脑图 画笔"},
    ]},
    {title:"高级功能",items:[
      {id:"programming",label:"可编程控件",terms:"编程 高级 组件 控件 开发工作台 脚本 JS TS 变量",hint:"启用控件、脚本和数据联动。关闭后保留画板内容，素材库仍可使用。"},
    ]},
    {title:"输入工具",items:[
      {id:"shortcuts",label:"快捷键",terms:"自定义 键盘 热键 按键 shortcut"},
      {id:"pressure",label:"手写压感曲线",terms:"笔压 压力 手写笔 压感笔 触控笔 笔迹 试写 等宽 轻压 重压"},
      {id:"latex",label:"LaTeX 公式",terms:"Markdown 数学 化学式 排版 扩展包 MathJax"},
    ]},
  ]},
  {id:"project",title:"工程与启动",icon:"file",windowsOnly:true,groups:[
    {title:"打开工程",items:[
      {id:"startup",label:"启动时",terms:"新建空白画板 打开上次使用的工程 最近"},
      {id:"openMode",label:"打开不同工程时",terms:"新窗口 复用当前窗口 多窗口"},
      {id:"watchExternalChanges",label:"监听外部文件变化",terms:"工程 修改 自动同步 更新 监控 通知"},
    ]},
    {title:"系统托盘",items:[
      {id:"prewarm",label:"后台预热",terms:"快速启动 常驻 驻留 退出 关闭窗口 空画板 内存 开机自启 自动预热"},
      {id:"startAtLogin",label:"开机自动预热",terms:"登录 Windows 自启动 开机自启 随系统启动"},
    ]},
    {title:"资源管理器",items:[
      {id:"icons",label:"工程文件图标",terms:"品牌笑脸 橙色分支 MG 文件签 ico"},
      {id:"thumbnails",label:"显示画板缩略图",terms:"文件预览 大图标"},
    ]},
  ]},
  {id:"save",title:"保存与恢复",icon:"save",windowsOnly:true,groups:[
    {title:"自动保存",items:[
      {id:"saveMode",label:"未命名画板保存位置",terms:"自动保存到桌面 询问保存位置 路径 关闭 文件名 首节点"},
    ]},
    {title:"恢复未命名画板",items:[
      {id:"drafts",label:"恢复草稿",terms:"恢复文件 异常退出 找回"},
    ]},
  ]},
  {id:"share",title:"共享",icon:"people",windowsOnly:true,groups:[
    {title:"加入共享",items:[
      {id:"name",label:"默认名称",terms:"多人 协作 昵称 共享名称 用户名 名字"},
    ]},
  ]},
] as const;

export type SettingsPage=typeof catalog[number]["id"];
export type Setting=typeof catalog[number]["groups"][number]["items"][number];

const normalize=(text:string)=>text.normalize("NFKC").toLowerCase();

function buildCatalog(surface:SettingsSurface){
  const pages=catalog.filter(page=>!("windowsOnly" in page)||surface==="windows");
  return pages.map(page=>{
    const groups=page.groups.map(group=>{
      const available=group.items.filter(item=>!("only" in item)||item.only.some(mode=>mode===surface));
      const items=available.map(item=>{
        const hint="hint" in item?item.hint:"";
        const index=normalize([page.title,group.title,item.label,item.terms,hint].join(" ")).replace(/\s/g,"");
        return {...item,index};
      });
      return {...group,items};
    });
    return {...page,groups};
  });
}

type Catalog=ReturnType<typeof buildCatalog>;
const indexes=new Map<SettingsSurface,Catalog>();

/** Android can reopen the sheet frequently. Reuse the same searchable items and stable props. */
export function settingsFor(surface:SettingsSurface){
  let pages=indexes.get(surface);
  if(!pages){pages=buildCatalog(surface);indexes.set(surface,pages);}
  return pages;
}

export function visibleSettings(catalog:Catalog,active:SettingsPage|undefined,query:string){
  const words=normalize(query).trim().split(/\s+/).filter(Boolean);
  const pages=new Set<SettingsPage>(),groups=new Set<Catalog[number]["groups"][number]>(),items=new Set<Setting["id"]>();
  for(const page of catalog){
    if(!words.length&&page.id!==active)continue;
    for(const group of page.groups)for(const item of group.items){
      if(words.length&&!words.every(word=>item.index.includes(word)))continue;
      items.add(item.id);
      groups.add(group);
      pages.add(page.id);
    }
  }
  return {pages,groups,items};
}

export type SettingsSurface="windows"|"native"|"web"|"phone";

const catalog=[
  {id:"canvas",title:"画布",icon:"display",groups:[
    {title:"外观",items:[
      {id:"theme",label:"主题",terms:"浅色 深色 跟随系统 外观跟随系统 明暗 亮色 暗色 夜间 颜色 配色 light dark system theme"},
    ]},
    {title:"画布操作",items:[
      {id:"navigation",label:"显示选择和平移工具",terms:"底栏 导航 手指",only:["phone"]},
      {id:"wheel",label:"滚动行为",terms:"鼠标 滚轮 触摸板 触控板 平移画布 缩放画布 捏合 zoom",hint:"捏合或按住 Ctrl 滚动始终缩放画布。"},
      {id:"snap",label:"拖动吸附",terms:"拖拽 对齐 等距 辅助线 边缘 中心线 shift alt option",hint:"按住 Shift 只吸附中心线，按住 Alt 暂停吸附。",only:["windows","native","phone"]},
      {id:"placement",label:"放置预览",terms:"浅淡 标准 清晰 关闭 透明度",hint:"调整新元素跟随指针移动时的预览效果。"},
    ]},
    {title:"性能",items:[
      {id:"performance",label:"帧率调试",terms:"最大帧率 限帧 刷新率 FPS 30 60 120 140 170 无限制",hint:"显示近 6 秒最低帧率，开启后可设置最大帧率。"},
    ]},
  ]},
  {id:"creation",title:"创作与输入",icon:"ink-pen",groups:[
    {title:"新建元素",items:[
      {id:"doubleClick",label:"双击画布空白处",terms:"双击空白 创建文本 创建便签 文字",hint:"在选择模式下，双击后直接输入。"},
      {id:"keepEmpty",label:"保留空白文本框",terms:"便签 空框 空白文字",hint:"新建文字或便签后，即使没有输入也保留空框。"},
      {id:"styles",label:"全局默认样式",terms:"默认值 样式恢复 恢复内置样式 保存所选元素 形状 文字 便签 文档 表格 连线 脑图 画笔"},
    ]},
    {title:"输入工具",items:[
      {id:"shortcuts",label:"快捷键",terms:"自定义 键盘 热键 按键 shortcut"},
      {id:"pressure",label:"手写压感曲线",terms:"笔压 压力 手写笔 压感笔 触控笔 笔迹 试写 等宽 轻压 重压"},
      {id:"latex",label:"LaTeX 公式",terms:"Markdown 数学 化学式 排版 扩展包 MathJax"},
    ]},
  ]},
  {id:"project",title:"工程与启动",icon:"file",groups:[
    {title:"打开工程",items:[
      {id:"startup",label:"启动时",terms:"新建空白画板 打开上次使用的工程 最近"},
      {id:"openMode",label:"打开不同工程时",terms:"新窗口 复用当前窗口 多窗口"},
    ]},
    {title:"资源管理器",items:[
      {id:"icons",label:"工程文件图标",terms:"品牌笑脸 橙色分支 MG 文件签 ico"},
      {id:"thumbnails",label:"显示画板缩略图",terms:"文件预览 大图标"},
    ]},
  ]},
  {id:"save",title:"保存与恢复",icon:"save",groups:[
    {title:"自动保存",items:[
      {id:"saveMode",label:"未命名画板保存位置",terms:"自动保存到桌面 询问保存位置 路径 关闭 文件名 首节点"},
    ]},
    {title:"恢复未命名画板",items:[
      {id:"drafts",label:"恢复草稿",terms:"恢复文件 异常退出 找回"},
    ]},
  ]},
  {id:"share",title:"共享",icon:"people",groups:[
    {title:"加入共享",items:[
      {id:"name",label:"默认名称",terms:"多人 协作 昵称 共享名称 用户名 名字"},
    ]},
  ]},
] as const;

export type SettingsPage=typeof catalog[number]["id"];
export type Setting=typeof catalog[number]["groups"][number]["items"][number];

/** Filter unavailable actions before matching so they never appear as search results. */
export function settingsFor(surface:SettingsSurface){
  return catalog.filter(page=>surface==="windows"||page.id==="canvas"||page.id==="creation")
    .map(page=>({...page,groups:page.groups.map(group=>({...group,items:group.items.filter(item=>
      !("only" in item)||item.only.some(mode=>mode===surface))}))}));
}

const normalize=(text:string)=>text.normalize("NFKC").toLowerCase();
export function matchesSetting(query:string,page:string,group:string,item:Setting){
  const index=normalize([page,group,item.label,item.terms,"hint" in item?item.hint:""].join(" ")).replace(/\s/g,"");
  return normalize(query).trim().split(/\s+/).every(word=>index.includes(word));
}

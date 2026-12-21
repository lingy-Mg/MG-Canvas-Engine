import {useLayoutEffect,useRef,useState} from "react";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {ConnectorTools} from "./ConnectorTools.tsx";
import {DockRail,InkSwatches,PaperSwatches} from "./DockPalettes.tsx";
import {defaultPenColor} from "../ink-toolbar.ts";
import {gridColumnChoices} from "../mind-structure-options.ts";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";

function TableOptions(){
  return <div id="table-options" popover="auto" role="group" aria-label="表格、甘特图与日历">
    <Control as="button" id="place-table" type="button" aria-label="表格">
      <svg aria-hidden="true" viewBox="0 0 64 40">
        <rect x="3" y="3" width="58" height="34" rx="4"/>
        <path className="sample-head" d="M3 7q0-4 4-4h50q4 0 4 4v6H3Z"/>
        <path d="M3 13h58M3 25h58M23 13v24M42 13v24"/>
      </svg>
      <strong>表格</strong><small>整理数据</small>
    </Control>
    <Control as="button" id="tool-gantt" type="button" aria-label="甘特图">
      <svg aria-hidden="true" viewBox="0 0 64 40">
        <rect x="3" y="3" width="58" height="34" rx="4"/>
        <path d="M20 3v34M34 3v34M48 3v34M8 11h7M8 20h7M8 29h7"/>
        <path className="sample-bars" d="M25 11h11M31 20h17M45 29h10"/>
      </svg>
      <strong>甘特图</strong><small>安排工期</small>
    </Control>
    <Control as="button" id="tool-calendar" type="button" aria-label="日历">
      <svg aria-hidden="true" viewBox="0 0 64 40">
        <rect x="6" y="5" width="52" height="32" rx="4"/>
        <path className="sample-head" d="M6 9q0-4 4-4h44q4 0 4 4v6H6Z"/>
        <path d="M17 2v7M47 2v7M6 15h52M15 22h2m9 0h1m10 0h1m9 0h2M15 30h2m9 0h1m20 0h2"/>
        <circle cx="37.5" cy="30" r="3"/>
      </svg>
      <strong>日历</strong><small>记录日程</small>
    </Control>
  </div>;
}

const phoneQuickTools=[
  ["shapes","图形"],["sticky","便签"],["connect","连接"],["mind","脑图"],
] as const;

function PhoneQuickTool({tool,label}:{tool:typeof phoneQuickTools[number][0];label:string}){
  const ui=useWorkspace(),command="tool-"+tool,state=useView(ui.control(command));
  return <button id={"phone-"+tool} type="button" className="tool" title={label} disabled={state.disabled}
    aria-pressed={state.selected??state["aria-pressed"]} aria-expanded={state["aria-expanded"]}
    aria-controls={tool==="shapes"?"shape-palette":undefined}
    onClick={event=>ui.dispatch(command,"click",event.nativeEvent)}>
    <HeaderGlyph name={tool}/><span>{label}</span>
  </button>;
}

function PhoneQuickTools(){
  const host=useRef<HTMLDivElement>(null);
  const [count,setCount]=useState(0);
  useLayoutEffect(()=>{
    const group=host.current,dock=group?.closest("#main-tools");
    const workspace=dock?.closest(".android-workspace"),add=dock?.querySelector<HTMLButtonElement>("#toggle-creation");
    if(!group||!dock||!workspace||!add)return;
    const reserved=[...dock.querySelectorAll("#tool-select,#tool-hand,#tool-multi"),add];
    const measure=()=>{
      if(!workspace.hasAttribute("data-phone")){setCount(0);return;}
      const style=getComputedStyle(dock);
      const usableWidth=dock.getBoundingClientRect().width
        -parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)
        -parseFloat(style.borderLeftWidth)-parseFloat(style.borderRightWidth);
      const gap=parseFloat(style.columnGap),minWidth=parseFloat(getComputedStyle(add).minWidth);
      const slots=Math.floor((usableWidth+gap)/(minWidth+gap));
      const occupied=reserved.filter(button=>button.getClientRects().length>0).length;
      const next=Math.min(phoneQuickTools.length,Math.max(0,slots-occupied));
      if([...group.children].slice(next).some(button=>button.contains(document.activeElement)))add.focus({preventScroll:true});
      setCount(next);
    };
    // The navigation buttons can appear during editing even when the rail stays the same width.
    const observer=new ResizeObserver(measure);
    observer.observe(dock);
    for(const button of reserved)observer.observe(button);
    measure();
    return ()=>observer.disconnect();
  },[]);
  return <div ref={host} className="phone-quick-tools">
    {phoneQuickTools.slice(0,count).map(([tool,label])=><PhoneQuickTool key={tool} tool={tool} label={label}/>)}
  </div>;
}

function PhoneCanvasCommand({command,label,icon=command,initiallyDisabled=false}:{
  command:"undo"|"redo"|"zoom-out"|"zoom-in"|"fit";label:string;icon?:string;initiallyDisabled?:boolean;
}){
  const ui=useWorkspace(),{disabled}=useView(ui.control(command));
  return <button id={"phone-"+command} type="button" className="workspace-command" aria-label={label}
    title={label} disabled={disabled??initiallyDisabled} onClick={event=>ui.dispatch(command,"click",event.nativeEvent)}>
    <HeaderGlyph name={icon}/>
  </button>;
}

function PhoneCanvasChrome(){
  const ui=useWorkspace(),zoom=useView(ui.control("zoom-read")).caption;
  const title=useView(ui.control("project-title")).caption??"画板";
  const status=useView(ui.control("status"));
  return <>
    <div id="phone-canvas-safe-area" aria-hidden="true"/>
    <div className="phone-canvas-bar">
      <Control as="button" id="phone-menu-open" type="button" className="workspace-command phone-menu-open"
        aria-label="菜单" aria-describedby="phone-board-context" title="菜单"
        aria-haspopup="dialog" aria-controls="phone-menu" data-canvas-top>
        <HeaderGlyph name="menu"/>
        <span id="phone-board-context" className="phone-board-context">
          <strong dir="auto">{title}</strong>
          <span className="phone-board-save" data-state={status["data-workspace"]}>
            {status.caption==="已自动保存到此设备"?"已自动保存":status.caption??"未保存"}
          </span>
        </span>
      </Control>
      <div id="phone-zoom" className="phone-canvas-controls" role="group" aria-label="缩放" data-canvas-top>
        <PhoneCanvasCommand command="zoom-out" label="缩小" icon="minus"/>
        <output id="phone-zoom-read" aria-label="当前缩放比例">{zoom??"100%"}</output>
        <PhoneCanvasCommand command="zoom-in" label="放大" icon="plus"/>
        <PhoneCanvasCommand command="fit" label="适合窗口"/>
      </div>
    </div>
    <div id="phone-history" className="phone-canvas-controls" role="group" aria-label="编辑历史" data-canvas-bottom>
      <PhoneCanvasCommand command="undo" label="撤销" initiallyDisabled/>
      <PhoneCanvasCommand command="redo" label="重做" initiallyDisabled/>
    </div>
  </>;
}

export function ToolDock({phoneMenus=false}:{phoneMenus?:boolean}){
  return (
<>
    {phoneMenus&&<PhoneCanvasChrome/>}
    <Control as="div" id="path-tools" className="tool-strip secondary-tools" role="group" aria-label="路径操作" hidden>
      <Control as="label" id="path-segment-label" className="dock-control" hidden><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-point"/></svg><span>段</span> <Control as="input" id="path-segment" type="number" inputMode="numeric" min="1" step="1" aria-label="选中路径段"/></Control>
      <Control as="button" id="path-insert" className="tool" type="button" aria-pressed="false" title="点路径插入，Enter 在选中段的参数中点插入" hidden><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-insert"/></svg><span>插入顶点</span></Control>
      <Control as="button" id="path-convert" className="tool" type="button" hidden><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-curve"/></svg><span>转为曲线</span></Control>
      <label className="dock-control part-control"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-point"/></svg><span>目标</span><Control as="select" id="path-part" aria-label="重叠时选择拖动目标" title="重叠时选择拖动目标" hidden><option value="auto">自动选点</option><option value="vertex">顶点</option><option value="out">起点柄</option><option value="in">终点柄</option></Control></label>
      <Control as="button" id="path-finish" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-check"/></svg><span>完成开放路径</span></Control>
      <Control as="button" id="path-close" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-loop"/></svg><span>闭合路径</span></Control>
      <Control as="button" id="path-cancel" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-close"/></svg><span>取消</span></Control>
    </Control>
    <Control as="div" id="mind-tools" className="tool-strip secondary-tools" role="group" aria-label="脑图主题操作" hidden>
      <div className="mind-dock-group" role="group" aria-label="编辑主题">
        <Control as="button" id="mind-child" className="tool" type="button" title="添加子主题"><HeaderGlyph name="child"/><span>子主题</span></Control>
        <Control as="button" id="mind-sibling" className="tool" type="button" title="添加同级主题"><HeaderGlyph name="sibling"/><span>同级主题</span></Control>
        <Control as="button" id="mind-edit" className="tool" type="button" title="编辑主题文字"><HeaderGlyph name="edit"/><span>编辑文字</span></Control>
        <Control as="button" id="mind-fold" className="tool" type="button"><HeaderGlyph name="fold"/><span>折叠</span></Control>
        <Control as="label" id="mind-grid-column-control" className="dock-control" hidden>
          <span>网格</span>
          <Control as="select" id="mind-grid-columns" value="" aria-label="网格列数">
            {gridColumnChoices.map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </Control>
        </Control>
        <Control as="button" id="mind-add-time" className="tool" type="button" hidden><HeaderGlyph name="plus"/><span>新增时间点</span></Control>
        <Control as="button" id="mind-schedule" className="tool" type="button" hidden><HeaderGlyph name="calendar"/><span>排期管理</span></Control>
      </div>
      <div className="mind-dock-group" role="group" aria-label="脑图属性">
        <div id="mind-panel-toggle-slot"/>
        <Control id="mind-format-tools" hidden/>
      </div>
      <div className="mind-dock-group" role="group" aria-label="导入与退出">
        <Control as="button" id="mind-outline" className="tool" type="button" title="粘贴导入脑图"><HeaderGlyph name="import"/><span>粘贴导入</span></Control>
        <Control as="button" id="mind-import-file" className="tool" type="button" title="从 Markdown、OPML 或 Word 创建脑图"><HeaderGlyph name="file"/><span>从文件导入…</span></Control>
        <Control as="button" id="mind-done" className="tool" type="button" title="退出脑图编辑"><HeaderGlyph name="check"/><span>退出编辑</span></Control>
      </div>
    </Control>
    <ConnectorTools/>
    <Control as="div" id="shape-palette" className="tool-strip secondary-tools" role="group" aria-label="形状工具" hidden>
      <Control as="button" id="shape-process" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-rect"/></svg><span>矩形 · 流程</span></Control>
      <Control as="button" id="shape-decision" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-diamond"/></svg><span>菱形 · 判断</span></Control>
      <Control as="button" id="shape-triangle" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-triangle"/></svg><span>三角形</span></Control>
      <Control as="button" id="shape-line" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-line"/></svg><span>自由直线</span></Control>
      <Control as="button" id="shape-arrow" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-arrow"/></svg><span>箭头</span></Control>
    </Control>
    <Control as="div" id="ink-tools" className="tool-strip secondary-tools ink-tools" role="group" aria-label="手写工具设置" hidden>
      <Control as="button" id="ink-pen" className="tool ink-tool" type="button" title="普通笔" aria-label="普通笔" aria-pressed="true"><svg aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-ink-pen"/></svg></Control>
      <Control as="button" id="ink-highlighter" className="tool ink-tool" type="button" title="荧光笔" aria-label="荧光笔" aria-pressed="false"><svg aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-marker"/></svg></Control>
      <Control as="button" id="ink-eraser" className="tool ink-tool" type="button" title="笔迹橡皮（擦除整笔）" aria-label="笔迹橡皮" aria-pressed="false"><svg aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-ink-eraser"/></svg></Control>
      <span className="tool-sep" aria-hidden="true"></span>
      <Control as="button" id="ink-thin" className="tool ink-weight" type="button" aria-label="细笔触" title="细笔触" aria-pressed="true"><svg aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-ink-stroke"/></svg></Control>
      <Control as="button" id="ink-thick" className="tool ink-weight thick" type="button" aria-label="粗笔触" title="粗笔触" aria-pressed="false"><svg aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-ink-stroke"/></svg></Control>
      <label className="ink-size"><Control as="input" id="ink-width" type="range" min="1" max="32" step="1" defaultValue="4" aria-label="笔触粗细"/><Control as="output" id="ink-width-value" htmlFor="ink-width">4</Control></label>
      <span className="tool-sep" aria-hidden="true"></span>
      <Control as="div" id="ink-swatches" className="ink-swatches" role="group" aria-label="预设颜色"><InkSwatches/></Control>
      <Control as="label" id="ink-custom" className="ink-custom" title="自选颜色"><Control as="span" id="ink-custom-chip" aria-hidden="true"></Control><Control as="input" id="ink-color" type="color" defaultValue={defaultPenColor} aria-label="自选颜色"/></Control>
      <span className="tool-sep" aria-hidden="true"></span>
      <Control as="button" id="ink-finger" className="tool ink-tool" type="button" title="手指书写" aria-label="手指书写" aria-pressed="false"><svg aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-hand"/></svg></Control>
    </Control>
    <div id="placement-preview" aria-hidden="true" hidden>
      <svg className="placement-shape" viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
        <rect width="100" height="100" vectorEffect="non-scaling-stroke"/>
        <polygon className="diamond" points="50,0 100,50 50,100 0,50" vectorEffect="non-scaling-stroke"/>
        <polygon className="triangle" points="50,0 100,100 0,100" vectorEffect="non-scaling-stroke"/>
      </svg>
    </div>
    <Control as="div" id="sticky-palette" className="tool-strip secondary-tools sticky-palette" role="radiogroup" aria-label="便签底色" hidden><PaperSwatches/></Control>
    <Control as="div" id="document-tools" className="tool-strip secondary-tools" role="group" aria-label="文档操作" hidden>
      <Control as="button" id="import-markdown" className="tool" type="button" title="导入 Markdown 文件"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-file"/></svg><span>导入 .md</span></Control>
    </Control>
    <DockRail>
      <div className="dock-group dock-navigation" role="group" aria-label="导航">
        <Control as="button" id="tool-select" className="tool selected" type="button" title="选择" aria-pressed="true">
          <svg aria-hidden="true" viewBox="0 0 24 24"><path className="glyph-solid" strokeWidth="1.2" d="M5 3.5 20 12l-6.8 1.2 3.1 6-3 1.5-3.2-6.2-4.2 4.7Z"/></svg>
          <span>选择</span>
        </Control>
        <Control as="button" id="tool-hand" className="tool" type="button" title="平移" aria-pressed="false">
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 13V6a1.5 1.5 0 0 1 3 0v4-5a1.5 1.5 0 0 1 3 0v5-3a1.5 1.5 0 0 1 3 0v4-2a1.5 1.5 0 0 1 3 0v5a6 6 0 0 1-6 6h-1a5 5 0 0 1-4-2l-3-4a1.5 1.5 0 0 1 2-2.1l2 1.4"/></svg>
          <span>平移</span>
        </Control>
      </div>
      <Control as="button" id="tool-multi" className="tool" type="button" aria-pressed="false" title="多选">
        <HeaderGlyph name="select"/><span>多选</span>
      </Control>
      {phoneMenus&&<PhoneQuickTools/>}
      <Control as="button" id="toggle-creation" className="tool" type="button" aria-expanded="false"
        aria-controls="creation-tools" title="创作工具">
        {phoneMenus?<HeaderGlyph name="plus"/>:
          <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><path d="M17.5 14v7m-3.5-3.5h7"/></svg>}
        <span>{phoneMenus?"添加":"创作工具"}</span>
      </Control>
      <Control as="div" id="creation-tools" className="dock-group dock-creation" role="group" aria-label="创作工具">
        <Control as="button" id="tool-shapes" className="tool" type="button" title="图形" aria-controls="shape-palette" aria-expanded="false" aria-pressed="false">
          <HeaderGlyph name="shapes"/>
          <span>图形</span>
        </Control>
        <Control as="button" id="tool-connect" className="tool" type="button" aria-controls="connect-tools" title="连接与箭头" aria-pressed="false">
          <HeaderGlyph name="connect"/>
          <span>连接</span>
        </Control>
        <Control as="button" id="tool-mind" className="tool" type="button" aria-pressed="false" title="新建脑图">
          <HeaderGlyph name="mind"/>
          <span>脑图</span>
        </Control>
        <div className="tool-sep" aria-hidden="true"></div>
        <Control as="button" id="tool-document" className="tool" type="button" title="放置 Markdown 文档" aria-pressed="false">
          <HeaderGlyph name="document"/>
          <span>文档</span>
        </Control>
        <Control as="button" id="tool-sticky" className="tool" type="button" title="单击放置浅黄便签，拖动指定大小，选「无底色」写文字" aria-controls="sticky-palette" aria-pressed="false">
          <HeaderGlyph name="sticky"/>
          <span>便签</span>
        </Control>
        <div className="table-tool-group">
          <Control as="button" id="tool-table" className="tool" type="button" title="表格、甘特图与日历" aria-pressed="false" aria-controls="table-options">
            <HeaderGlyph name="table"/>
            <span>表格</span>
          </Control>
          <button type="button" id="table-picker" popoverTarget="table-options" aria-label="表格、甘特图与日历" title="表格、甘特图与日历">
            <svg aria-hidden="true" viewBox="0 0 16 16"><path d="m4 10 4-4 4 4"/></svg>
          </button>
        </div>
        <Control as="button" id="tool-interactions" className="tool" type="button" title="添加交互组件" aria-controls="component-shelf">
          <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="6"/><circle cx="15" cy="12" r="3" fill="currentColor"/></svg>
          <span>组件</span>
        </Control>
        <Control as="button" id="tool-section" className="tool" type="button" title="绘制区域框" aria-pressed="false">
          <HeaderGlyph name="section"/>
          <span>区域框</span>
        </Control>
        <div className="tool-sep" aria-hidden="true"></div>
        <Control as="button" id="tool-path" className="tool" type="button" title="逐点绘制矢量路径" aria-pressed="false">
          <HeaderGlyph name="path"/>
          <span>路径</span>
        </Control>
        <Control as="button" id="tool-ink" className="tool" type="button" title="手写" aria-controls="ink-tools" aria-pressed="false">
          <svg aria-hidden="true" viewBox="0 0 24 24"><Control as="use" id="ink-main-icon" href="#glyph-ink-pen"/></svg>
          <Control as="span" id="ink-main-label">手写</Control><Control as="i" id="ink-main-color" aria-hidden="true"></Control>
        </Control>
        <Control as="button" id="tool-image" className="tool" type="button" title="导入 PNG、JPEG 或静态 WebP">
          <HeaderGlyph name="image"/>
          <span>图片</span>
        </Control>
      </Control>
      <Control as="button" id="tool-element-notes" className="tool" type="button" title="画板备注" aria-haspopup="dialog" aria-controls="element-notes">
        <HeaderGlyph name="note"/><span>备注</span>
      </Control>
      <div className="dock-group dock-history" role="group" aria-label="编辑历史">
        <Control as="button" id="undo" className="tool" type="button" title="撤销" disabled>
          <HeaderGlyph name="undo"/>
          <span>撤销</span>
        </Control>
        <Control as="button" id="redo" className="tool" type="button" title="重做" disabled>
          <HeaderGlyph name="redo"/>
          <span>重做</span>
        </Control>
      </div>
    </DockRail>
    <TableOptions/>
    <div id="calendar-editor" role="dialog" aria-labelledby="calendar-edit-day" hidden>
      <div className="day-heading">
        <button type="button" data-prev="" aria-label="上一天" title="上一天">‹</button>
        <h3><button type="button" id="calendar-edit-day" aria-label="跳转日期" title="选择日期" aria-expanded="false"/></h3>
        <button type="button" data-next="" aria-label="下一天" title="下一天">›</button>
      </div>
      <div className="day-jump" hidden>
        <input type="date" min="0001-01-01" max="9999-12-31" aria-label="跳转到日期"/>
        <button type="button" data-today="">今天</button><button type="button" data-go="">前往</button>
      </div>
      <div className="day-modes" role="group" aria-label="日程视图">
        <button type="button" data-mode="list">清单</button>
        <button type="button" data-mode="write">批量编辑</button>
        <button type="button" data-mode="search">搜索</button>
      </div>
      <section className="day-month" aria-label="选择日期" hidden/>
      <button type="button" data-label="" aria-expanded="false" hidden>＋ 日期标注</button>
      <div className="day-holiday">
        <label htmlFor="calendar-holiday">标注</label>
        <input id="calendar-holiday" type="text" aria-label="日期标注" placeholder="可选，显示在日期右侧" autoComplete="off"/>
        <button type="button" data-reset-holiday="" title="清空日期标注">清空</button>
      </div>
      <textarea aria-label="当天日程" placeholder="写下当天安排，每行一条" rows={5}/>
      <section className="day-list" aria-label="当天清单" hidden/>
      <button type="button" data-add-note="" hidden>＋ 添加日程</button>
      <section className="day-quick" hidden>
        <label><span/><input type="text" aria-label="单条日程" autoComplete="off" placeholder="输入时间或安排"/></label>
        <div><small>Enter 保存并继续</small><button type="button" data-dismiss-note="">取消</button>
          <button type="button" data-submit-note="">保存</button></div>
      </section>
      <section className="day-transfer" hidden>
        <strong/><input type="date" min="0001-01-01" max="9999-12-31" aria-label="目标日期"/>
        <div className="day-shortcuts"><button type="button" data-offset="1">次日</button>
          <button type="button" data-offset="7">一周后</button></div>
        <div><button type="button" data-back="">返回</button><button type="button" data-copy="">复制</button>
          <button type="button" data-move="">移到该日</button></div>
      </section>
      <section className="day-search" hidden>
        <input type="search" aria-label="搜索日程" placeholder="搜索所有月份的日程或日期"/>
        <div className="day-results"/>
      </section>
      <output aria-live="polite"/>
      <div className="day-receipt" hidden><span role="status"/><button type="button" data-undo-note="">撤销</button></div>
      <div className="day-footer"><span/><button type="button" data-cancel="">取消</button><button type="button" data-save="">完成</button></div>
    </div>
</>
  );
}

import {tr} from "../i18n.ts";
import {isMacApp} from "../native-clipboard.ts";
import {useState} from "react";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";

const installSkill="npx skills add lingy-Mg/MG-Canvas-Engine --skill mg-canvas-diagrams";
const skillPage="https://skills.sh/lingy-mg/mg-canvas-engine/mg-canvas-diagrams";
const quickstart="https://github.com/lingy-Mg/MG-Canvas-Engine/blob/main/docs/AI-CLI.md";

function AiSnippet({label,value,copyLabel}:{label:string;value:string;copyLabel:string}){
  const [feedback,setFeedback]=useState("");
  async function copy(){
    try{
      await navigator.clipboard.writeText(value);
      setFeedback(tr("已复制"));
    }catch{
      setFeedback(tr("复制失败，请选中文字手动复制。"));
    }
  }
  return <div className="desktop-ai-snippet">
    <div className="desktop-ai-snippet-heading">
      <strong>{label}</strong>
      <button type="button" className="button desktop-ai-copy" aria-label={copyLabel} onClick={()=>void copy()}>
        <HeaderGlyph name="copy"/>{tr("复制")}</button>
    </div>
    <code>{value}</code>
    <div className="desktop-ai-copy-status" role="status">{feedback}</div>
  </div>;
}

export function DesktopAiGuide(){
  const mac=isMacApp();
  return <div className="desktop-ai-guide">
    <p className="desktop-ai-intro">{tr("在 Codex 或 Claude Code 中使用图个明白技能，编辑流程图和脑图，整理分组、动图与附件。")}</p>

    <section className="desktop-file-section" aria-labelledby="desktop-ai-install">
      <h2 id="desktop-ai-install">{tr("安装绘图技能")}</h2>
      <p>{tr("无需下载软件源码。安装 Node.js 后，在 AI 客户端使用的项目目录打开终端，运行对应的命令。也可以把完整的 mg-canvas-diagrams 技能文件夹放到个人目录下的 ")}<code>.agents/skills/</code>{tr("。配套脚本使用 Python 3。")}</p>
      <div className="desktop-ai-snippets">
        <AiSnippet label="Codex" value={installSkill+" -a codex --copy"} copyLabel={tr("复制 Codex 安装命令")}/>
        <AiSnippet label="Claude Code" value={installSkill+" -a claude-code --copy"} copyLabel={tr("复制 Claude Code 安装命令")}/>
      </div>
    </section>

    <section className="desktop-file-section" aria-labelledby="desktop-ai-try">
      <h2 id="desktop-ai-try">{tr("在 AI 对话中试用")}</h2>
      <p>{tr("在 Codex 可输入 ")}<code>$mg-canvas-diagrams</code>{tr(" 选用。Claude Code 可通过技能名调用。")}</p>
      <AiSnippet label={tr("在 Codex App 里编辑和另存")} copyLabel={tr("复制对话画板提示词")}
        value={tr("用 $mg-canvas-diagrams 画一张电商系统架构图，分区展示网关、下单、支付、库存、消息队列和存储，标明调用方向。优先在对话里展示完整画板，让我能缩放、平移、改文字、拖动节点并另存为 .mgcanvas。")}/>
      <p>{tr("连接技能自带的 MCP App 后，在对话中滚轮缩放、拖动平移。点底部「编辑」进入完整网页工作台，点「另存为」在原工程旁保存新副本。没有预览时，可请助手生成离线网页，打开后编辑并下载工程。")}</p>
      <AiSnippet label={tr("示例提示词")} copyLabel={tr("复制示例提示词")}
        value={tr("使用 mg-canvas-diagrams 读取技能自带的 examples/mixed-layout.mgcanvas，用 --tasks 展开「上线排期」分支，列出日期、已完成和待办事项。")}/>
      <AiSnippet label={tr("创建并检查画板")} copyLabel={tr("复制建图提示词")}
        value={tr("使用 mg-canvas-diagrams，先查 tools。用技能里的 examples/review-ops.json 新建一份发布检查画板，保留可编辑脑图、网址便签和公式。用 inspect 核对已完成和未完成的分支，再用 verify 检查文件。")}/>
      <AiSnippet label={tr("检查并修正排版")} copyLabel={tr("复制排版检查提示词")}
        value={tr("使用 mg-canvas-diagrams，在当前画板先核对名称和修订。用 canvas_audit 和 canvas_snapshot 检查文字溢出、遮挡和间距，用 canvas_media 核实素材。只预演需要修正的对象，确认没有新增问题再提交，保留锁定和原有分组。复查并展示修正前后的画面。")}/>
      <AiSnippet label={tr("整理动图和附件")} copyLabel={tr("复制素材提示词")}
        value={tr("使用 mg-canvas-diagrams，先查 tools。把我提供的 GIF 和 PDF 放到一张新画板，保留动画原件，给 PDF 留出正文预览空间。把两者编为一组并锁定。回读分组、锁定和文件框尺寸，校验原件，并说明哪些效果需要打开工作台确认。")}/>
      {!mac&&<p>{tr("Windows 安装目录的 ai-tools 文件夹也附带 Python 工具和示例。用 tools 查看本机支持的操作。已有画板先读取修订和对象 ID，再做局部修改。")}</p>}
    </section>

    <section className="desktop-file-section" aria-labelledby="desktop-ai-mcp">
      {mac?<><h2 id="desktop-ai-mcp">{tr("让 AI 操作当前画板")}</h2>
        <p>{tr("在 AI 客户端中设置本机 MCP。命令填下方应用内的可执行文件路径，参数填 mcp 和 --stdio。如果应用放在其他目录，请替换路径。")}</p>
        <AiSnippet label={tr("可执行文件路径")} value="/Applications/图个明白 · Map It Out.app/Contents/MacOS/mg-canvas-desktop" copyLabel={tr("复制路径")}/>
        <p>{tr("打开目标窗口，先请 AI 核对标题。MCP 访问最近激活的工作台，包括未保存的修改。加密画板禁止访问。")}</p>
        <h3>{tr("在 Mac 上读取已保存的工程")}</h3>
        <p>{tr("在访达中右键点应用，选择「显示包内容」，打开 Contents/Resources/ai-tools。在这个目录中用 Python 3 运行下方命令，把示例路径换成工程的实际路径。")}</p>
        <AiSnippet label={tr("读取工程目录")} value={'python3 mgcanvas.py read "$HOME/Desktop/Board.mgcanvas"'} copyLabel={tr("复制读取命令")}/>
        <p>{tr("安装 Node.js 24 后，可直接用包内工具校验和编辑普通工程，无需下载源码。离线导出 PNG 还需 Python Playwright 和 Chromium。")}</p>
        <AiSnippet label={tr("校验工程")} value={'python3 mgcanvas.py verify "$HOME/Desktop/Board.mgcanvas"'} copyLabel={tr("复制校验命令")}/>
      </>:<><h2 id="desktop-ai-mcp">{tr("让 AI 操作当前画板")}</h2>
      <p>{tr("要读写当前窗口中尚未保存的内容，可以配置本机 MCP。在 AI 客户端中把安装目录里的 ")}<code>mgcanvas.exe</code>{tr(" 设为本地命令，参数填 ")}<code>mcp</code>{tr("。在同一 Windows 用户会话打开目标画板，先请 AI 读取画板标题，再让它编辑。完整指南提供两个客户端的配置命令。")}</p>
      </>}
    </section>

    <section className="desktop-file-section" aria-labelledby="desktop-ai-resources">
      <h2 id="desktop-ai-resources">{tr("在线资料")}</h2>
      <div className="desktop-ai-snippets">
        <AiSnippet label={tr("skills.sh 技能页")} value={skillPage} copyLabel={tr("复制技能页链接")}/>
        <AiSnippet label={tr("CLI 与 MCP 使用指南")} value={quickstart} copyLabel={tr("复制完整指南链接")}/>
      </div>
    </section>
  </div>;
}

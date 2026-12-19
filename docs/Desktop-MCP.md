# 连接 Windows 工作台的 MCP 客户端

安装图个明白后，打开工作台并载入要编辑的画板。在支持本地 MCP stdio 的客户端中加入以下配置，将 `command` 换成实际安装目录中 `mgcanvas.exe` 的绝对路径。示例使用全新安装的默认目录，从 MG Canvas 升级的用户可继续使用原来的 CLI 路径。

```json
{
  "mcpServers": {
    "mgcanvas": {
      "command": "C:/Users/your-name/AppData/Local/图个明白 · Map It Out/mgcanvas.exe",
      "args": ["mcp"]
    }
  }
}
```

客户端启动 `mgcanvas.exe mcp`，由它通过本机 IPC 连接当前 Windows 用户已打开的工作台。切换工程后，工具会访问切换后的画板。客户端只需允许运行此本地命令，即可通过 stdio 使用画布工具。服务的工具目录限于工作台提供的五个工具。

| 工具 | 用法 |
| --- | --- |
| `canvas_read` | 读取画板、选区和视口。用 `detail:"context"` 读取可搜索的结构化内容，返回当前 `revision`。 |
| `canvas_edit` | 编辑对象、连线、脑图主题或表格单元格，整理分组与层级，锁定、解锁或导入小型资源。批次对应一次撤销。 |
| `canvas_draw_flow` | 用 Mermaid 或结构化图定义创建可编辑的流程图。 |
| `canvas_history` | 在当前工作台的历史中执行撤销或重做。 |
| `canvas_view` | 定位对象或适配视口，返回当前显示位置与字号。 |

可先让客户端执行 `canvas_read` 查找目标对象，再用返回的 `revision` 作为 `baseRevision`，给本次编辑分配唯一的 `operationId`。在工作台按撤销，或者用最新修订调用 `canvas_history`，都操作同一份历史。请求超时且结果未知时，先重新读取当前画板。需要重试同一次编辑时，原样发送它的参数，包括原有的 `baseRevision` 和 `operationId`。

收到 `NO_WINDOW` 时，打开工作台后重试。遇到 `BUSY` 时，在界面完成当前输入或文件操作。遇到 `STALE` 时，先读取最新对象和修订，再决定下一次编辑。工具调用返回结构化结果及同内容的 JSON 文本，客户端可据此显示或处理错误。

[画布工具参数与示例](AI-CLI.md#页面画布工具)

## 分组、锁定和资源

在当前窗口的 `tools/list` 中核对操作。新版 `canvas_read` 用 `{"detail":"context","kind":"group"}` 查看直接成员 `members`、含内部绑定线的 `objectIds` 和已有工程锁 `lockedIds`。局部编组、解散、变换用 `groupObjects`、`ungroup`、`transformGroup`。锁定整组时，读取目标的 `objectIds` 填到 `setLocked.ids`，单独提交。已锁定的成员不可随整组移动。[分组批次示例](AI-CLI.md#分组与工程锁定)

小型资源可通过 `canvas_edit` 的 `addImage`、`addAttachment` 提交原始 Base64。调用前核对桌面参数上限。实时工具不读本机路径。查询 `kind:"image"` 看 `animated`，查询 `kind:"attachment"` 看 `previewFormat` 和 `previewFrame`。文件正文需要工作台实际解码。[动图和文件框](AI-CLI.md#动图和文件框)

## 查找和编辑画板内容

`canvas_read` 的 `detail:"context"` 从已提交的画板生成 `mgcanvas-context/1`。用 `query` 搜索 ID 或文字正文，用 `ids` 限定对象，用 `kind` 限定返回条目的类型。例如下面的 `tools/call` 参数可定位名称含「门口屏幕」的脑图主题，包括折叠分支中的主题。

```json
{"name":"canvas_read","arguments":{"detail":"context","kind":"topic","query":"门口屏幕"}}
```

`entries` 包含对象 ID 和与其类型相关的信息。连线的 `from`、`to` 保留锚定对象及端口，分组成员带 `group`。主题的 `id` 是脑图 ID，`topicId` 是主题 ID，同时返回 `parentId`、`depth`、从零开始的兄弟顺序 `position` 和折叠状态。单元格的 `id` 是表格 ID，`row`、`col` 从零开始。Markdown 和便签可按正文搜索，图片返回元数据。

长文字的 `text` 提供命中附近的片段，并标记 `textTruncated:true`。需要完整文本、样式或几何时，按 `ids` 读取 `detail:"full"`。结构化读取默认每页 20 条，最多 100 条。继续读取时保持查询条件，将 `nextOffset` 传给 `offset`，并用上一页的 `revision` 设置 `baseRevision`。跨页查找宜使用默认画板范围或明确的 `ids`。若工程在读取期间更新，重新从第一页查找。

找到目标后可将下列操作放入 `canvas_edit` 的 `operations`，用查询返回的 `revision` 设置 `baseRevision`，并提供新的 `operationId`。填写实际查询返回的 ID 与行列。

```json
[
  {"op":"topic","id":"mind-booking","topicId":"topic-display","fields":{"text":"入口看板"}},
  {"op":"cell","id":"table-booking","row":1,"col":0,"text":"入口看板"}
]
```

组内对象、主题、单元格及脑图结构修改都要带查询返回的直接父组 `group`。主题可设置 `fields.date`、`fields.note`、`fields.appearance` 或 `fields.collapsed`。新版可传 `date:null`、`note:null` 清除相应字段。单元格操作保留原有样式。桌面 CLI 的 `read --args-file` 支持同样的查询参数。在源码仓库可以直接从磁盘或已授权的浏览器会话读取相同的结构化结果，并将上述操作交给 `apply`。

```powershell
node scripts/mgcanvas.mjs context --file docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas --kind topic --query 门口屏幕
node scripts/mgcanvas.mjs context --session $session --id mind-booking --kind topic --limit 10
```

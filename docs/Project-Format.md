# `.mgcanvas` 工程格式

保存、恢复与兼容性故障见[找回画板与保护原件](Board-Recovery.md)。桌面版默认在 ZIP 内保留最近 3 版，支持关闭，也可额外开启本机 10 版。新恢复记录写入应用数据目录。旧版和磁盘 CLI 的同目录 `.mgcanvas-history` 保留独立快照。

## 加密画板 MGCE v1

Windows 和 macOS 桌面版的加密画板沿用 `.mgcanvas`。读取时先检查前 8 字节，命中 MGCE 就进入[密码解锁流程](Encryption-Design.md)。普通 ZIP 或 JSON 的版本规则只用于普通文件和已通过认证的内容。主文件明文是去掉缩略图的完整 ZIP，最大 288 MiB。恢复文件的明文是独立的完整恢复记录，含基准修订、压缩工程和可选草稿。两者分别认证，禁止增量追加。

| 字节偏移（含首尾） | 含义 |
| --- | --- |
| 0–7 | 十六进制标识 `89 4D 47 43 45 0D 0A 1A` |
| 8–11 | 版本 1、用途（1 工程，2 恢复）、参数档 1、保留字节 0 |
| 12–27 | 16 字节工程盐，新建、另存和改密时重新生成 |
| 28–59 | 每次写入随机生成的 32 字节快照盐 |
| 60–71 | 12 字节随机数 |
| 72–75 | 小端无符号 32 位明文长度 N |
| 76 起 | N 字节密文，随后为 16 字节认证标签。文件总长必须恰好为 N + 92 |

参数档 1 使用 NFC 规范化的 UTF-8 密码与工程盐，按 Argon2id v1.3（65536 KiB、3 轮、4 路）派生 32 字节工程密钥。每次写入以工程密钥为输入，使用快照盐与 HKDF-SHA-256 派生 32 字节快照密钥。`info` 是 ASCII 字节 `MGCanvas/MGCE` 紧接头部第 8–11 字节。AES-256-GCM 使用头内随机数和完整的 76 字节头部作为附加认证数据。具体实现见[容器编解码](../src-tauri/src/desktop_encryption.rs)和[独立回读测试](../scripts/check-desktop-encryption.py)。

## 大图和资源容量

工作台确认添加大图或超出默认总容量的文件后，ZIP 清单和 JSON v1/v3 工程在顶层保存可选的 `largeAssets: true`。它仅记录这张画板的选择。新建画板省略该字段，粘贴对象时沿用目标画板的选择。单图 8 MiB、2400 万像素和资源合计 48 MiB 共用一次确认，见[操作说明](Editing.md#文字与图片属性)。

读写仍会校验原件、图片尺寸、资源引用和总字节数。每版原件合计最多 192 MiB，单张图最多 268,435,456 像素，ZIP 或 JSON 文件最多 288 MiB，ZIP 单份清单解压后最多 72 MiB。旧版应用可能拒绝超过旧限额的工程。

## 先辨认版本

手写新文件从[易读 JSON 工程](#易读-json-工程)开始。改已有工程先用 [CLI 读修订与 ID](AI-CLI.md#修改已有画板)，避免直接改 ZIP 清单。调试兼容问题时分三层判断。

| 层次 | 识别位置 | 判断依据 |
| --- | --- | --- |
| 容器 | ZIP 的 `board.json` 是 `mg-canvas.archive` v1。单文件 JSON 是 `mg-canvas.project` v1 或 v3 | ZIP 单独保存资源字节，JSON 内嵌 Base64。v3 使用有序对象数组。外层版本不表示对象能力 |
| 文档 | `document.schemaVersion`，易读工程由解码器推导 | [内容版本与分组](../core/document.ts)根据实际对象和组织关系推导。不要用应用版本号或最新文档号覆盖原值 |
| 可选字段与宿主 | 图文卡、组件库、程序、风格、视图以及控件配置版本 | 相同文档版本仍可能有不同字段。保留原件，使用交付目标的 `verify` 验证，再重开检查展示和交互 |

| 文档能力 | 常见版本条件 |
| --- | --- |
| 基础对象、笔迹、路径、贝塞尔段 | 1、2、3、4。旧笔迹工程可能保留版本 2 |
| 单层形状组、表格、区域框、扩展分组和工程锁 | 低版本形状组可使用 5，其他分别从 6、7、8 起。分组、锁的 `baseVersion` 记录底层内容 |
| 联动、扩展脚本、表格映射 | 9 包括控件、主题 `work` 或稳定表格键，10 支持版本 2 的联动配置 |
| [日历与标注](AI-Batches.md#编辑日历)、[独立甘特图](#独立甘特图)和[任务绑定](#跨图任务绑定) | 11 为普通日历，12 加日期标注，13 包含独立甘特图或原生任务关系。组合时按实际内容推导 |

### 视图、组件与程序

可选顶层字段 `view` 记录打开时的画布视图，例如 `{"center":{"x":120,"y":-40},"zoom":1.25}`。中心点使用世界坐标，缩放 1 表示 100%。视图不进入文档对象和撤销历史。缺失或无效时，工作台可使用本机记录或适配全部内容。窗口大小、位置和显示器信息只在本机保存。

`automation` 是可选的持久化数据，独立于控件和旧应用脚本。`globals` 保存整板交换值，`modules` 保存板级 JS / TS 源码，`program` 是画板入口，`nodes` 以稳定内部 ID 记录对象、显式组和保留的逻辑组。节点的 `data`、`defaults`、`bindings`、`program` 分别描述当前值、初值、字段绑定和事件程序。`members` 和 `scope` 可保留解组后的逻辑作用域。几何包含关系由场景派生。程序的 `refs` 是静态别名到对象 ID 的映射，失效值为 `null`。`moduleNames` 为依赖列表，`modules` 可携带跨板复制的模块快照。运行时、时钟、编译缓存和临时帧不保存。

区域框支持 `transparent:true`。通用定义使用 `kind:"fragment"`，`owner` 可为普通素材，`members` 是独立片段。应用全局库位于本机存储，放置时将资源写入当前工程。读取能力取决于客户端支持的字段，不能只依赖原有内容版本号。详见[复制、默认值与兼容性](Programming.md)。

当前工作台支持可选的 `componentDefinitions`。旧式应用定义的每个名称对应主按钮 `owner`、独立的成员文档 `members` 和可选参数显示名 `labels`。每份定义最多 1000 个对象，全板最多 64 份定义、合计 10000 个对象。成员文档不嵌套定义或代码库，媒体字节由画板统一存储。尚未放置的定义也占用对应资源和共享模块。

`interaction.definition` 表示主动接收脚本更新，`parts` 保存脚本之外的成员引用，`parameterLabels` 保留独立副本上的参数显示名。实际脚本、参数、坐标与本地别名存在各自的对象上。删除一个放置对象不会清除库里的定义。旧工程原样打开，不会自动转换引用。0.2.71 等旧版可能拒绝含新字段的工程，请使用当前工作台。

自 0.2.69 起文档可选 `scriptLibrary`，例如 `{"pricing":"fn total(n) = n * 12"}`。键是区分大小写的模块名，值是源码。空库省略，最多 64 个模块，单个源码不超过 16 KiB。库不新增画布对象，原生工程、易读 JSON 和增量修订会保留它，删除最后一个模块后增量字段为 `null`。未使用该字段的旧工程保持原版本。含代码库的新工程需使用支持该字段的版本，旧版可能拒绝打开。布局保存为普通对象坐标，预览、调用索引、兼容报告和事件历史均不入工程。

共享应用沿用版本 2 的 `interaction.script`、`aliases` 和 `parameters`。脚本内的 `use` 和 `instance(...)` 通过别名指向本画板按钮，标题保留 `{param.step}` 等原始占位符。跨画板请用「开发工作台 → 组件与参数 → 跨画板复制」展开代码。运行状态和事件历史属于当前会话。工程顶层版本不变，含新语法的工程请使用 0.2.68 或更新版本运行。

独立组件沿用 `interaction.kind` 与 `settings.variant`。目录按用途分组，分类和搜索结果不写入工程。邮箱等专用输入可用可选字段 `settings.fieldStyle` 保存附加外观（`line`、`filled`、`stacked`），校验仍按 `variant` 执行。既有 `kind:"variable"` 保留原编号、值与引用，已停止新建。本版扩展变体白名单，新增可选的 `size`、`icon`、`feedback` 和 `feedbackText`。未绑定的复选框可用字符串 `mixed` 表示部分选中。展开位置、悬停、下拉搜索草稿和键盘焦点不写入工程。旧工程无需迁移，使用新样式或新字段后旧版严格校验器可能拒绝打开，请另存副本。控件的配置版本与工程顶层版本彼此独立。

工具箱的待办清单使用矩形卡片，`content.kind` 为 `todo`，`content.title` 是标题，`content.readOnly` 为可选只读设置。`label` 保存 Markdown 任务列表，每行以 `- [ ] ` 或 `- [x] ` 开头。普通文本行按未完成处理，允许同名，忽略空行，保留原顺序。编辑时最多 12000 个 UTF-16 代码单元，包含标记和换行。完成数由内容计算。旧版 `textarea` 控件的 `settings.variant:"todo"` 和 `value` 仍可读取。

[夯和拉](Editing.md#夯和拉)榜单是矩形 `shape` 卡片，`content.kind` 为 `tier`，`label` 保存标题。`content.ranking.tiers` 按显示顺序保存 1 至 12 个分档，每档含 `name`、`color`（六位十六进制色值，带 `#`）和 `items`。`content.ranking.pool` 保存待排项目。两处项目合计最多 256 个，每项的 `text` 是名称或图片说明，`image` 可选，引用本卡 `content.media` 中图片的 `path`。纯图片项目的 `text` 为空字符串，不自动写入文件名。可选的 `content.ranking.imageSize` 是榜单默认图片大小，省略为 100。图片项目的可选 `size` 覆盖它，两者都是 50 到 200 的整数百分比。档名和项目文字分别限 24 和 80 个 UTF-16 代码单元，均为单行。原图随工程保存，动图播放状态和拖动预览不写入工程。

## ZIP、缩略图与资源

Windows 安装版和 macOS 版在「设置 → 工程与启动」中提供「显示画板缩略图」开关，默认关闭。开启后，保存和导出的 ZIP 工程可以在 ZIP 注释中携带 `MGCANVAS-PNG/1:` 和 Base64 编码的 PNG，最长边 256 像素。该注释可省略，不改变工程版本、清单和资源条目。空画板、预览失败或容量不足时仍可正常保存。易读 JSON 不携带预览。

预览会随文件一起传递。在 Windows 当前窗口切换开关后，已绑定路径的普通画板会在空闲时自动添加或移除预览。其他窗口和旧工程不会因此批量改写。开启后，编辑旧工程并等待自动保存，或按 Ctrl+S 即可添加预览。Mac 用户可在切换开关后重新保存或另存为新文件。资源管理器和访达可能保留已缓存的缩略图，实际显示取决于视图和系统设置。Mac 版的缩略图和快速查看扩展仅读取普通 ZIP 的文件头和最后 65,557 字节中的预览，不解压画板，也不访问附件路径。

桌面工作台保存以及「文件 → 导出工程文件…」默认生成 `.mgcanvas` ZIP 包。压缩的 `board.json` 保存 `format:"mg-canvas.archive"`、`version:1`、可选名称和一份 `document`。`document` 包含画板结构、文字和资源元数据。图片与附件的原始字节存于 `assets/<资源 ID>.bin`，路径中的资源 ID 按 `encodeURIComponent` 编码。每个资源 ID 对应一个条目，可被多个对象引用。工程打开时校验清单、条目大小与 CRC。

新写出的 ZIP 另存独立压缩的 `history/0.json`，与当前清单内容相同。可选的 `history/1.json` 和 `history/2.json` 分别对应前两次不同的保存。当前清单记录 `historyCount`（含当前版）、`historyAssets`（额外资源数）及可选 `historyWarning`，各版可带毫秒时间戳 `savedAt`。旧版清单用 `assetEntries` 将资源 ID 指向与默认路径不同的条目。仅完全相同的原始字节可共享，旧版独有资源存入 `history/assets/<序号>.bin`。这些条目可能保留已删除的内容，详见[分享与恢复注意事项](Board-Recovery.md#从历史版本找回)。

严格读取依次尝试主清单、镜像、前两版。每次独立校验文档和该版引用的全部资源。使用后备清单时返回 `recoveredVersion`（镜像为 0），以便调用方禁止覆盖原件。Windows 工作台写入整包以轮换旧资源，仍支持旧包和恢复日志。旧版严格限制 ZIP 目录的客户端可能无法读取带历史的新包。仅需当前内容时可用易读 JSON。

交互打开使用 `readRecoverableProjectInput`。主清单和镜像均未通过严格读取时，先对可校验的当前清单尝试局部恢复，再依次检查完整旧版。没有完整旧版时才尝试修复旧版。ZIP 条目依然检查大小、路径与 CRC。JSON 只处理已知格式及可确定边界的记录。只损坏编号表时单独重建编号，保留合法 ID、名称、历史计数及原有分组版本。其他异常按字段和对象隔离，原件保持不变。恢复的文档和资源须通过正常校验，不能用空画板替代读取失败。

`rescueIssues` 只在打开时传递字段、原因、可选的对象 ID 与占位标记。恢复内容须解除原件关联，另行保存。用户可在[恢复详情](Board-Recovery.md#打开后提示恢复副本)中检查。保存校验、后台刷新和 CLI 写入不使用局部恢复路径。

图片和附件条目采用 ZIP 的存储模式。桌面工作台和网页在项目工作线程中编解码，保存时转移资源快照的缓冲区。读取大 ZIP 文件时按条目取数据。可运行 `node --expose-gc scripts/bench-project-archive.ts`，测量小画板、大型清单和两种附件规模的编解码耗时。该基准覆盖文件数据和桌面传输字符串在 Node 中的处理时间。

大清单的主件与镜像可以共用一次压缩结果，ZIP 中仍写入两个独立条目。封包后分别解压、检查 CRC，核对两份文本均与待写内容相同，完整校验文档和每份资源。不同版本引用同一资源时优先按资源 ID 查找，再逐字节核对。跨 ID 复用也要求字节完全相同。

运行 `node --expose-gc scripts/bench-project-archive.ts 5 --history` 比较首次封包、已有三版后编辑、内容不变时重新封包的中位耗时。计时包含 ZIP 内历史的读取、轮换和成品校验，不计资源快照复制、线程启动和落盘。每组最后逐版重开并比对资源。

Windows 工作台的工程保存、自动保存、正常打开和外部修改重读通过二进制 IPC 交换工程内容。手动保存已经绑定的工程时，工作台等待正在写入的检查点，随后由本次原子写入保护恢复。另存时仍会在打开文件选择器前保存恢复检查点。磁盘写入保留修订检查和临时文件同步，恢复文件兼容已有版本。

Windows 首次启动时，创建 WebView2 窗口、解压工作台主脚本及样式、读取工程和恢复快照可以并行。新建空画板或回退到空画板时，等工作台应用窗口位置和大小再显示，最多等一秒，页面加载异常时也能关闭窗口。工作台在挂载过程中准备首次打开请求，等编辑器就绪才应用结果。原生层先为启动工程预留窗口，再接收后续打开请求，避免同一工程打开两次。

新窗口打开支持分段读取、没有待选恢复副本且 `board.json` 前的资源区至少为 1 MiB 的工程时，先传 ZIP 尾部，显示只读布局。隐藏窗口通过待打开路径的本机索引读取窗口布局，在显示预览、解锁或恢复选择框之前应用。预览和正式打开共用同一份视图偏好，按设置选取本机记录、清单内已校验的视图或整板适配。预览不改变当前文档和文件关联。复用可见窗口时，仍在成功绑定后才应用新工程的布局。WebView2 支持共享缓冲区时，其余字节通过只读映射一次交给工作台，单次上限 50 MiB。前端取得副本后立即释放映射，将缓冲区移交工作线程。旧运行时、映射失败或超出单次上限时，沿用同一份快照按 4 MiB 分块传入。旧格式、较小工程和待恢复工程沿用整包传输。单次传输大小不改变工程资源总量、单张图片或保存上传的限制。

对原生层识别的未压缩原件，读取快照时按 ZIP 目录逐项检查长度和 CRC。工作线程只对同一份分段快照复用这个结果，清单始终校验。布局无法识别或原生校验失败时，走完整 ZIP 校验流程。工作台仍需核对清单引用、资源大小和图片文件头，绑定前检查磁盘修订，避免将缺损原件写回或覆盖其他程序的新修改。

画布先显示占位框，图片实际解码和尺寸复核、动图播放及附件预览随视野加载。单张图片解码失败时保留原始字节并提示。此时保存工程仍会保留全部原件。向当前工作台导入工程或同步外部修改时，仍在替换文档前逐张解码校验图片。

新版 Windows 恢复文件使用 `MG-CANVAS-RECOVERY/3` 日志，直接保存 ZIP 字节和 UTF-8 草稿。检查点以 SHA-256 校验封装，后续帧可以记录字节变更，或在工程内容相同时只记录草稿。打开时可读取第 1、2、3 版恢复文件。已有路径的工程默认在停笔 5 秒后或连续编辑约 60 秒时尝试写回。工作台会用最新且不含草稿的检查点回执请求写回，原生层重新核对工程和恢复文件的修订。手动保存也可复用同一检查点。写回期间产生的新编辑会单独记录并重新计时。大工程按 4 MiB 分块传入 Windows 原生层，快照收齐后才开始保存。

Windows 磁盘路径可用 `cargo test --release --offline --locked --manifest-path src-tauri/Cargo.toml --bin mg-canvas-desktop bench_native_project_io -- --ignored --nocapture` 单独测量。此基准在临时目录测量 45 MiB ZIP 大小的读盘、恢复检查点、保存变更和复用检查点保存，输出各阶段的中位数。

可在 Windows 上运行 `node --expose-gc scripts/bench-project-tail.ts`，对照整包保存和只重写 ZIP 尾部的实验。样例在临时目录生成，分别带 0、8 和 45 MiB 附件，连续交替修改同一条文字。脚本报告编码耗时、应用层写入量与原生写盘耗时，原型计入旧尾部备份和同步开销。

## 易读 JSON 工程

`mg-canvas.project` 版本 3 是可用文本编辑器或脚本直接编写的 UTF-8 JSON 工程。可通过「文件 → 导出易读工程…」生成。工作台和 CLI 也能直接打开旧的版本 1 工程。用桌面工作台修改并保存旧工程时会写成 ZIP。CLI 对已有工程执行编辑时沿用原格式。[会议室预约示例](fixtures/Editable-Project.mgcanvas)

在 Windows 上，通过「文件 → 导出」选取格式，两种导出都通过系统保存对话框写出独立的 `.mgcanvas` 文件。对话框默认建议在画板名后加上「副本」或「易读」。要更换当前画板的保存位置，请用文件侧栏的「另存为…」。

下列文件可以直接保存成 `.mgcanvas`。添加节点时在 `objects` 中添加一条记录即可。`from` 和 `to` 引用节点 ID。

```json
{
  "format": "mg-canvas.project",
  "version": 3,
  "id": "booking-flow",
  "objects": [
    {"id": "request", "kind": "shape", "at": {"x": 0, "y": 0}, "label": "提交预约"},
    {"id": "review", "kind": "shape", "at": {"x": 220, "y": 0}, "label": "审批"},
    {"id": "link", "kind": "connector", "from": "request", "to": "review"}
  ]
}
```

## 工程字段

- `id` 是工程 ID，`objects` 按从底到顶排列。对象 ID 在工程中唯一。ID 最多 128 个字符，以英文字母或数字开头，其余可以含字母、数字、`_`、`.`、`:` 和 `-`。
- `title`、`fileName` 和 `theme` 可省略。画板绘图风格 `theme` 支持默认 `paper`、手绘 `sketch`、轻线白板 `fineline`、蓝墨手稿 `manuscript`、黑白印刷 `press`、彩色直角 `block`、柔雾彩色 `mist`、工程蓝图 `blueprint`、钢笔淡彩 `ink` 和荧光手账 `marker`。其他字符串按默认风格显示，保留原值。脑图对象自己的 `theme` 和原始颜色独立保存。
- `groups` 列出各组的直接成员。例如 `{"intake":["request","review"],"overview":["intake","picture"]}`。每组至少两个成员，每个对象或子组最多有一个直接父组，禁止循环，最多嵌套 32 层。成员可包含完整脑图、表格和两端自由的连线。区域框及有绑定端点的连线不写入成员表。两端均绑定在组内的线归最近的共同父组。
- `lockedIds` 是不重复的对象 ID 列表，例如 `["picture","review"]`。没有锁定对象时省略。锁定整组时保存各对象 ID，包括组内连线。图层的临时锁定和隐藏状态不写入工程。
- 底层内容版本低于 9 时，混合类型分组、嵌套分组或保存锁定使用 v8。更高版本保留内容版本。分组保存为 `flowGroups.members`，锁定保存为 `layerLocks.ids`，两者的 `baseVersion` 均记录底层对象版本。仅含普通流程节点的单层分组继续兼容原格式。
- `assets` 可省略。图片资源包含 `id`、`mime`、`pixelWidth` 和 `pixelHeight`。附件资源包含 `id`、`mime:"application/octet-stream"` 和 `byteLength`。易读 JSON 工程的资源还包含原始文件字节的 `base64`。
- `baseVersion:2` 只用于保留旧手写工程在删除全部笔迹后的文档版本。新工程由对象内容推导内部版本。

### 附件引用

独立文件框可用 `reference` 代替 `assetId`，例如 `{"kind":"relative","path":"./资料/合同.pdf"}` 或 `{"kind":"absolute","path":"D:/资料/合同.pdf"}`。两种字段互斥，引用不能带 `web`。路径用正斜杠，禁止空段、向上遍历和网络地址。相对基准为画板文件的父目录。开板时只验证结构，授权、文件大小、时间戳和预览不写入工程。只有内嵌资源写入资源表。

包含引用的文档、分组和锁定基础版本为 16，优先于脑图概要、计时器等内容。移除最后一处引用后按剩余对象重新计算。ZIP、易读 JSON 和兼容 JSON 的外层版本保持不变。转换导出只携带当前内容及其镜像，原板和撤销历史不变。参见[附件交接](Editing.md#附件引用与交接)。

## 对象写法

Web 组件沿用 `attachment` 的尺寸和附件资源，增加可选 `web` 字段。普通附件不带此字段。旧版工作台可能无法识别它。

| `web.kind` | 内容与资源 |
| --- | --- |
| `empty` | 空组件，引用空附件 |
| `url` | `assetId` 的 UTF-8 内容为 HTTP 或 HTTPS 导航入口 |
| `html` | `assetId` 的 UTF-8 内容为单页源码。可选 `path` 保留 HTML 文件名，默认 `index.html` |
| `project` | `web.files` 为最多 4096 条 `{path,assetId}`，`web.entry` 是 HTML 入口相对路径。未选择入口时为 `""`。对象的 `assetId` 指向入口、无入口时的首个文件或空清单的空附件 |

项目路径使用正斜杠，区分大小写，不允许空段、上级目录、绝对路径、反斜杠或盘符。文件中的链接仍可使用 `../`。所有文件都纳入资源校验、去重、撤销和复制。单个网页项目展开后最多 48 MiB，原件也计入画板总容量。浏览历史、当前页和网页输入不写入工程。

图文文档可直接打开[入场指引](../skills/mg-canvas-diagrams/examples/field-note.mgcanvas)。同一原件可能被 `assetId`、`shape.content.media` 或项目组件定义引用。复制时同步重映射，清理前检查所有引用与历史快照。图片映射的宽高与资源像素一致，附件不带像素宽高。详见[路径与资源对照](../skills/mg-canvas-diagrams/references/media-groups.md#图文文档和-obsidian)。

每条记录都要包含 `id` 和 `kind`。`at` 是对象左上角的整数世界坐标，`origin` 是脑图原点。对象支持旋转时，`rotation` 用弧度表示，省略时为 `0`。

整组缩放和旋转直接写入成员的几何与样式，解散分组后仍保留。表格和文件对象的 `rotation` 也可为非零值，围绕对象中心旋转。脑图可额外保存 `boardTransform`，其中 `scale` 为 0.01 至 100 的等比缩放系数，`rotation` 为弧度。先按脑图自己的布局与字号比例排版，再相对 `origin` 旋转、缩放。省略该字段时按原尺寸和方向显示。

| `kind` | 常用字段 |
| --- | --- |
| `shape` | 写 `at` 和 `label`。默认矩形，也可写 `shape:"diamond"` 或 `"triangle"`。按形状补充默认宽高、圆角与颜色，可直接覆写 `width`、`height`、`cornerRadius`、`fill`、`stroke` 等字段。Markdown 和便签将正文写入 `label`，并写 `content:{"kind":"markdown"}` 或 `content:{"kind":"sticky"}`。默认字号分别为 16 和 19。计算卡片用 `content:{"kind":"calculator","title":"活动预算（元）"}`，默认字号 22，标题可省略，限一行、96 个 UTF-16 代码单元。`label` 保留逐行算式、空行和注释。结果与错误在打开时重算，文件中只存原文和样式。 |
| `connector` | 写 `from`、`to`。纯 ID 分别使用东侧出口和西侧入口。自选端口写 `{"kind":"anchor","objectId":"request","portId":"south"}`，自由端写 `{"kind":"free","point":{"x":0,"y":0}}`。默认直角路由 `orthogonal`、末端箭头 `end` 和空拐点列表。说明文字写入 `label`，手动拐点写入 `waypoints`。 |
| `mindmap` | 写 `origin` 和 `topics` 数组。根主题写 `id` 和 `text`，子主题增加 `parentId`。同一父主题下的顺序由数组顺序决定。主题可直接带 `collapsed`、`side`、`appearance` 和 `date`。`date` 是 `YYYY-MM-DD` 格式的日历日期。脑图的 `layout` 默认 `balanced`。 |
| `text` | 写 `at` 和 `text`。默认宽高 `240 × 24`、字号 16、左对齐。可直接写其他尺寸和文字样式。 |
| `timer` | 写 `at`。默认宽高 `352 × 264`、`rotation:0`、`mode:"countdown"`、`seconds:600`、`audible:true`。可改为 `mode:"stopwatch"`。两种模式均保留 1 至 5999 的整数秒数，供倒计时使用。可选 `title` 为非空单行名称，最长 40 个 UTF-16 码元。可选 `progress` 见下文。 |
| `calendar` | 写 `at`、`month`（如 `"2026-12"`）和 `entries`（如 `{"2026-12-09":"会议\n取件"}`）。默认宽高 `840 × 620`，`rotation` 为 0。 |
| `gantt` | 独立甘特图，写 `at`、`width`、`height`、`title` 和有序的 `tasks` 数组。[示例](fixtures/Canvas-Gantt.mgcanvas) |
| `table` | 写 `at` 和等宽的二维 `cells`。普通单元格直接写字符串，单独设置样式时用 `{"text":"待办","style":{"fontWeight":700}}`。默认宽高 `288 × 96`。 |
| `section` | 写 `at`、`width`、`height`。宽高最小为 `96 × 80`，各自最大为 `1000000`。`title` 为单行标题，最多 120 个 UTF-16 代码单元，默认「未命名区域」。`description` 默认为空，最多 400 个 UTF-16 代码单元。`color` 可写 `slate`、`blue`、`teal`、`amber` 或 `violet`，默认 `blue`。 |
| `image` | 写 `at`、`assetId`、`width` 和 `height`。图片的 `shadow:false` 等属性直接写在对象上。 |
| `attachment` | 写 `at`、`name` 以及 `assetId` 或 `reference`。`name` 是下载时使用的文件名。直接编写易读 JSON 时默认宽高为 `272 × 54`。支持预览的文件框至少需要 `228 × 174`，正文由工作台解码。磁盘批次 `addAttachmentFile` 可按扩展名自动选择[预览尺寸](../skills/mg-canvas-diagrams/references/media-groups.md#动图与文件框验收)。 |
| `path`、`ink` | 路径沿用原生顶点与曲柄。笔迹 `brushVersion` 的 1、4、5、6、7、8 分别对应普通笔、铅笔、钢笔、画笔、马克笔、斜头荧光笔。保留旧版 2 的圆头荧光笔和 3 的模拟笔迹。笔压和偏移保存在 `samples`，激光笔不产生对象。见[笔迹格式](Ink.md#项目和版本)。 |

文字、普通形状（含控件）、连线、区域框、附件标签和日历使用可选的 `fontFamily`。脑图主题写在 `appearance`，便签和文档写在 `content`，表格和单元格写在 `style`。省略沿用原有字体。黑体、宋体、楷体和微软雅黑分别为 `simhei`、`simsun`、`kaiti`、`yahei`。本机字体写成 `local:字体家族名`，工程不包含字体文件或设备字体列表。旧版可能无法识别新增字段或字体名。

普通日历使用内部文档 v11。含 `holidays` 的日历使用 v12，分组、锁定和脚本可同时使用。移除最后一个日历后按剩余对象选择版本。日程按公历日期 `YYYY-MM-DD` 保存，年份范围 0001–9999，不作时区转换。`month` 为当前显示月份，`entries` 保存所有月份，空日省略。每个值最多 4000 个 UTF-16 代码单元，用 LF 分行，各行非空且无首尾空白。`weekStart` 为 1（默认周一）或 0（周日），`weekends` 默认 true，`lines` 为 1–6 的整数，默认 2。`accent` 默认 `#ff6000`，`background`、`color` 可省略，三者均用 `#RRGGBB`。

行首可写完成标记 `✓ `，再写一个颜色标记 `🔵 `、`🟢 `、`🔴 ` 或 `🟣 `。两者都可省略，每个标记后留一个空格。例如 `✓ 🔵 核对名单`。标记占用当天的文本限额，原有同格式文字也按此显示。清单操作、跨日移动和复制直接修改 `entries`。选中日期、输入草稿和搜索结果均不写入工程。`weekends` 只控制周末底色。

`holidays` 沿用 v12 的字段名，可省略。按 `YYYY-MM-DD` 保存用户填写的日期标注，例如 `{"2026-12-09":"读书节"}`。标注为单行文字，最多 32 个 UTF-16 代码单元，无首尾空白。未填写的日期和旧工程中的空字符串均显示为空白。清空标注时移除对应日期键，最后一条清空后省略该字段。`entries` 与 `holidays` 分开存储，移动或复制日程不会带走日期标注。

`section` 推导出内部文档 v7，可与现有表格和流程组共存。区域框始终画在普通对象下方。其范围由自身坐标和尺寸决定，框内各对象仍是独立记录。

普通流程形状可用 `labelDirection:"vertical"` 将 `label` 从上到下排成一列。省略该字段时横排，也可显式写 `"horizontal"`。兼容格式导出在 `flowLabelDirections` 中保存方向，由支持竖排的版本读取。

连线的 `from` 和 `to` 还可以绑定到对象上的具体位置。用 `{"kind":"anchor","objectId":"note","relative":{"x":1,"y":0.25}}` 指向便签右边缘从上往下四分之一处。带宽高的对象按旋转前的局部框计算，两个比例均在 0 到 1 之间。路径和笔迹的 `relative` 则是相对其 `at` 的世界坐标偏移量。用 `{"kind":"anchor","objectId":"line","along":0.5}` 指向另一条线按实际走线长度计算的中点，`along` 范围为 0 到 1。禁止引用自身或循环引用。每个绑定端点只使用 `portId`、`relative`、`along` 中的一种。旧工程的端口和自由端保持原样，含新绑定的工程需用支持该功能的版本打开。

普通图形（无卡片内容的 `shape`）和矢量路径（`path`）的可选字段 `linePattern` 取 `solid` 或 `dashed`，省略时为实线。ZIP 和易读 JSON 直接保存对象字段，兼容 JSON 在顶层 `outlinePatterns` 中按对象 ID 保存，旧版按实线显示。圆形和胶囊沿用 `rect`，圆角为短边一半，圆形宽高相等。

浏览器、手机和 Windows 原型外框沿用原生路径分组。开启「内容跟随」时，外轮廓闭合路径附带 `wireframe`，其中 `contents` 为跟随的独立对象 ID 数组，允许为空。开启「内容裁剪」时另存 `clip: true`。每个对象至多归属一个外框，裁剪不改变对象几何数据。关闭跟随后省略整个字段。ZIP 和易读 JSON 直接保存，兼容 JSON 在顶层 `wireframes` 中按外轮廓 ID 保存，旧版仍可显示普通路径和完整内容。

连线的 `arrow` 可设为 `none`、`start`、`end` 或 `both`。`linePattern` 可选 `solid`（默认实线）、`dashed`（虚线）、`dotted`（点线）或 `dashDot`（点划线）。`arrowhead` 可选 `triangle`（默认实心）、`open`（开放）、`stealth`（燕尾）或 `diamond`（菱形）。ZIP 和易读 JSON 在连线对象上保存线型和箭头形状。兼容 JSON 将两项放在顶层 `connectorStyles` 中，以连线 ID 为键，旧版可按实线和实心箭头显示。

普通流程形状和连线可用 `labelFontSize`（8–72 的整数）设置标签字号，用 `labelFontWeight`（400、500、600、700）设置字重。省略时采用该对象类型的默认样式。兼容 JSON 将这两个字段分别放在按对象 ID 索引的 `flowLabelSizes` 和 `flowLabelWeights` 中。

普通流程形状可以同时设置 `label` 和 `assetId`。添加图片后的节点仍为 `kind:"shape"`，连线使用原来的节点 ID 与端口。读取带节点图片或新增图片格式的工程需要支持相应功能的版本。

带图形状的 `imageSettings` 缺省时保持旧排版，空对象使用自适应图文排版。主题的 `image` 包含 `assetId`、`pixelWidth`、`pixelHeight`，尺寸必须与资源一致。两种图片都可以设置 `size`（`small`、`medium` 或 `large`），或用 `width` 指定等比宽度，二者互斥。设置 `only:true` 隐藏节点底色、轮廓和标题，标题原文仍保留。仅图片的流程节点可用 `imageFrame` 保存原外框宽高。JSON v1 的 `topicImages` 与 `flowImages` 单独存储这些扩展。分支复制、组件和资源回收需要遍历每个主题的图片引用。

普通流程形状、连线和脑图主题可选填 `note`，用于保存多行纯文字备注，最多 4000 个 UTF-16 代码单元。换行写为 `\n`，没有备注时省略字段。ZIP 和易读 JSON 直接保存 `note`。兼容 JSON 的 `flowNotes` 按对象 ID 保存流程节点和连线的备注，`topicNotes` 按脑图 ID、主题 ID 两级保存主题备注。旧版读取兼容 JSON 时可打开图形和标题，备注需要支持该字段的版本。

脑图主题的 `appearance.align` 可选 `left`、`center` 或 `right`。省略时所有层级的节点文字均居中。ZIP 和易读 JSON 直接保存该字段，兼容 JSON 的 `topicAlignments` 按脑图 ID、主题 ID 两级保存手动设置的值。

### 脑图概要

脑图可选填 `summaries` 数组，每条概要在同一张脑图里引用原主题。例如，要概括「异裂」和「消除反应」，可以在已有这两个主题的脑图对象上加入以下字段。

```json
{
  "summaries": [
    {"id":"review","text":"考前易错点","topicIds":["heterolysis","elimination"],"offsetY":12}
  ]
}
```

- `id` 在图内唯一，不能与主题 ID 重复。`text` 为非空纯文字，可换行，最多 800 个 UTF-16 码元。`topicIds` 引用同图现有的非根主题，不能重复。创建或调整范围时至少选择两项。引用不改变原有父子关系，位置变化和折叠不改写引用。
- `offsetY` 可省略，表示标题在自动位置基础上的纵向偏移。删除来源后允许剩余一项或零项。仅当 `topicIds` 为空时，必须另存 `anchor`，例如 `{"x":380,"y":72}`，标明标题中心相对脑图原点的位置。以上数值均为未经脑图缩放的局部坐标。首次保留最后位置时已计入原偏移，后续手调才再次写入偏移。括号、引线、折叠标记和编辑状态均不写入文件。
- ZIP、易读 JSON 与兼容 JSON 均保留这些字段。含概要且无外部附件引用时内部文档和分组、锁定的底层版本为 v15，需用支持概要的版本打开。浏览器手动保存使用独立的脑图概要副本。删除最后一条概要时省略 `summaries`，按剩余内容重新推导版本。

## 用 CLI 新建、转换和验证

```powershell
node scripts/mgcanvas.mjs new --format editable --out booking.mgcanvas
node scripts/mgcanvas.mjs export --file old.mgcanvas --format archive --out booking-zipped.mgcanvas
node scripts/mgcanvas.mjs export --file old.mgcanvas --format editable --out readable.mgcanvas
node scripts/mgcanvas.mjs verify --file readable.mgcanvas
node scripts/mgcanvas.mjs export --file readable.mgcanvas --format legacy --out compatible.mgcanvas
```

`export --session` 同样接受 `--format archive` 和 `--format editable`。转换输出到新文件。`verify` 检查对象 ID、引用、主题结构、整数坐标、表格和资源数据。文件也可交给 CLI 的 `apply` 进行带修订检查的批量修改。

向左、向右和双向脑图可在整图上保存 `density`，例如 `{"mode":"compact","compact":12,"loose":30}`。可选的 `mode` 为 `compact` 或 `loose`，省略代表默认档。两档的同名数值只记录手调间距（4～80），省略时分别使用 10 和 26。原有 `spacing` 仍供默认档和其他结构使用，省略时为 17。旧图不按数值推断档位。ZIP 和易读 JSON 直接保存，兼容 JSON 按脑图 ID 存在顶层 `mindDensities`。旧版读取兼容 JSON 时沿用原有间距，另存可能丢失新档位。

脑图的 `structureOptions` 保存展开方向、网格列数与对齐、时间轴方向和刻度等设置，整图鱼骨方向沿用 `fishboneDirection`。分支根的 `branchStructure` 可指定独立布局及其 `options`。鱼骨图的整图和分支选项均支持 `fishboneFlow`，可取 `paired`（默认上下交替）、`above`（仅上方）或 `below`（仅下方）。整图根或独立分支根的直属子项可用 `side` 记录左右偏好。兼容 JSON 保留整图一级分支的原有字段，按脑图 ID、主题 ID 分别把独立结构存入 `topicBranchStructures`，把嵌套结构下的侧别存入 `topicBranchSides`。读取时先还原结构再校验侧别。

整图和分支共用[十种脑图布局](../skills/mg-canvas-diagrams/references/mindmap.md#选用结构布局)，新建脑图默认向右（`right`）。含已移除布局、主题行列数据或相关单元格绑定的旧工程无法打开。需要行列数据时，使用独立的 `table` 对象。

时间轴主题用 `date` 表示里程碑或任务起点，选填 `endDate` 表示结束日期，两者均为 `YYYY-MM-DD`。结束日期必须有起点且不得早于起点，工期包含首尾两天。可编辑格式直接写在主题上，兼容 JSON 分别存放在 `topicDates` 和 `topicEndDates`，按脑图 ID 和主题 ID 索引。只有 `date` 的旧工程仍按里程碑打开。旧版软件可能忽略结束日期或不识别新结构选项。[可编辑示例](fixtures/Timeline-Launch.mgcanvas)

### 跨图任务绑定

版本 13 中，画布对象可带 `taskLinks` 数组。每个成员以本地 `key` 定位，`group` 表示同一件任务。脑图与甘特图分别引用主题 ID 和任务 ID。普通流程节点使用 `node`，名称取图形标签，状态存在成员中。日历为每项任务分配单独的 ID，成员保存 `text`、`date`、`progress` 和可选的 `endDate`、`owner`。日历的 `entries` 保持普通逐行日记，调整行号或改名不会重新配对。解除或删除另一端后，流程和日历可以保留无组的独立任务。

同组每个对象至多一处，最多一处为汇总分支。读入时校验成员、引用和各处内容的一致性。编辑在历史事务内按字段传播，冲突或受保护目标令整次编辑取消，撤销直接恢复原快照。复制多处时仅保留副本内部的关联，重新分配组 ID。该过程不依赖 `interaction` 或脚本授权。[工作原理](Task-Links.md)

### 独立甘特图

含 `timer` 的文档和组织关系至少使用版本 14。计时器不带脚本、`interaction` 或 `taskLinks`。无 `progress` 时待机，有进度时一律暂停打开。文件不含起始时刻、截止时刻或自动运行指令。

- `progress.elapsedMs` 必填，为本轮已计的毫秒数，取非负安全整数。
- 倒计时还须写 `durationSeconds`，表示本轮实际总秒数（1 至 5999 的整数），与下轮预设 `seconds` 分开。`elapsedMs` 可以超过总时长，差值表示超时。
- 正计时可写 `splitsMs`，最多 1000 个严格递增的正整数，表示每次记段时的累计毫秒数，不能大于 `elapsedMs`。例如 `"progress":{"elapsedMs":82000,"splitsMs":[30000,65000]}` 表示已记两段，本段已用 17 秒。

浏览器手动保存使用独立的计时器副本。删除最后一个计时器后，文档按其余内容确定版本。旧版软件可能无法打开带新字段的画板，请保留原件。

不含外部附件引用、计时器、脑图概要且含独立 `gantt` 或 `taskLinks` 的文档使用 `schemaVersion:13`，混合分组和锁定的 `baseVersion` 同为 13。移除最后一项相关数据后，文档按剩余内容确定版本。易读工程外层仍为版本 3，桌面 ZIP 和旧式 JSON 均可保存。浏览器手动保存使用独立的任务画板副本。旧版软件可能拒绝此对象，请保留原件。

标题为非空单行，最多 160 个 UTF-16 代码单元。每图至多 5000 项任务。任务有本图唯一的 `id` 和非空 `text`（最多 2000 个 UTF-16 代码单元），子任务以 `parentId` 指向前面的父任务，各分支按深度优先顺序连续排列。允许没有任务的空图。

- `date` 和 `endDate` 格式为 YYYY-MM-DD。只写起点表示里程碑，写起止两天表示含首尾的工期，都不写表示未排期。
- `owner` 为 1 到 64 个 UTF-16 代码单元的单行名称。`progress` 为 0 至 100 的整数，缺省为 0。分支按叶子任务汇总。`predecessors` 是 1 到 100 个不同的本图任务 ID，不能自引、成环或引用缺失任务。
- 可选 `range` 是日历栏的首末日期数组。拖动首尾任务时保留原刻度，排期超出范围时自动适配。任务与画板其他对象的 ID 空间独立，复制整图会保留内部关系。

### 脑图甘特图视图

脑图的甘特图视图沿用主题层级、`date`、`endDate` 和完成状态。新增可选的非空 `task` 对象。可编辑格式和 ZIP 文档直接保存该字段，旧式 JSON 通过顶层 `topicTasks[脑图ID][主题ID]` 保存，工程与文档版本保持不变。旧程序可能忽略扩展表，或拒绝含新字段的工程。需要交给旧版时，请保留原件。[甘特图示例](fixtures/Gantt-Opening.mgcanvas)

| 字段 | 约束 |
| --- | --- |
| `task.owner` | 非空单行负责人名，最多 64 个 UTF-16 代码单元，不能含制表符。 |
| `task.progress` | 1 到 99 的整数。未填为 0，完成用 `completed:true`，不能同时写入进度。父主题显示叶子进度的平均值，与完成机制一样，原叶子成为分支后自身进度暂不参与汇总。 |
| `task.predecessors` | 同一脑图中 1 到 100 个互异的主题 ID。缺失引用、自依赖和循环依赖会使工程校验失败。排期冲突可暂时存在，以便调整。 |

视图的展开、筛选、时间刻度、汇总日期与依赖连线均不写入工程。

需要指定分支自身的结构时，可在子主题写 `branchStructure`，例如 `{"layout":"timeline","options":{"timelineFlow":"vertical"}}`。未指定的后代沿用上一级布局。整图的 `structureOptions` 与分支的 `options` 均可设置 `timelineScale`（默认 `calendar`，可选 `equal`）和 `timelineTicks`（默认 `auto`，可选 `day`、`week`、`month`、`quarter`、`year`）。日期等距时使用起止日期作为刻度。

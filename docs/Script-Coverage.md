# 画板脚本与人工操作对照

这份清单对应当前的[快捷命令目录](../app/shortcut-commands.ts)、[脚本命令目录](../features/interaction-catalog.ts)和[工作台请求](../features/interaction-host.ts)。按最终能完成的编辑归类。修复顺序和具体复现见[联动复查与验收结果](Interaction-Review.md)，当前能用的语法见[脚本手册](Scripting.md)。

### 按常见场景查找

表格逐轴适应和均分用 `row.fit`、`column.fit`、`row.even`、`column.even`。按首行或首列填充用 `range.down`、`range.right`。单独调整字号用 `text.style(label, "fontDelta", 2)`，按相对位置取同级主题用 `topic.sibling(task, 1)`。

另增 2 至 8 个元素的分组、排列和分布、逐层调整、区域框、自由连线、端口与拐点、分支布局、主题查找、配色、图片节点及路径编辑。可直接运行[排列、连线与分组示例](Scripting.md#示例七排列连线与分组)。

[文档与脑图示例](Scripting.md#示例八从文档生成脑图)涵盖大纲导入与分支转换。可对选定 Markdown 源文设置段落和行内格式。表格用 `view.range` 选中连续区域。工作台另支持保存、桌面文件、剪切、复制分支、脑图导出、区域内容、时间点、后续排列预览和恢复隐藏图层。可选择生成文档副本或单独确认原位转换。时间点和后续排列仍需用户确认。

## 怎么读

| 分类 | 桌面命令 ID | 四种配置去重后的 ID | 判断依据 |
| --- | ---: | ---: | --- |
| 脚本 | 171 | 174 | 给定明确目标、参数和权限，已有对应的领域操作。批量规模和字段按手册限制 |
| 工作台 | 60 | 62 | 脚本可以发起独立请求，平台处理实际操作，用户仍可取消 |
| 部分 | 4 | 4 | 能实现部分效果，目标类型、批量、选区或参数存在差距 |
| 待补 | 2 | 2 | 尚无直接等价操作，按使用场景决定补领域命令或工作台请求 |
| 手动 | 75 | 79 | 保留人工控制，含导航、工具会话、保护和窗口操作 |
| 合计 | 312 | 321 | `desktop` 312、`web` 306、`native` 298、`android` 303 个 ID |

同一个动作在不同平台可以有不同 ID，多个预设也可共用一条脚本命令。表中数量仅用于定位和检查遗漏，不能当成功能完成率或自动化通过率。这里核对了源码注册项。属性面板、菜单专有操作、手势和平台文件对话框还需单独核对。建议先检查表格编辑、连线、脑图属性、甘特图和资源管理，再覆盖其他面板。

## 逐项查找

下表按命令 ID 分组，空格分隔各项，末尾的 `*` 匹配该前缀下所有 ID。脚本函数的参数和授权限制见手册。「部分」列明效果上的限制。「手动」保留人工操作。

| 分类 | 快捷命令 ID | 对应入口或限制 |
| --- | --- | --- |
| 工作台 | `undo redo copy paste copy-board-markdown download-attachment` | `history.*`、`clipboard.*` 以及 `attachment.save`，单独确认。剪贴板使用当前选区。 |
| 工作台 | `project-open project-export-editable project-export-markdown project-export-png project-export-html import-markdown mind-import-file project-export desktop-share` | 用 `board.request` 请求导入、导出或打开共享面板，平台决定是否可用。 |
| 手动 | `project-print` | 用户在打印预览中选择范围、样式和页面，再打开系统打印对话框。 |
| 手动 | `board-find` | 用户在画板或当前分组内查找、定位结果并返回原视图。 |
| 手动 | `desktop-always-on-top` | 用户切换 Windows 主窗口的始终置顶状态。 |
| 工作台 | `fit zoom-in zoom-out zoom-reset tool-select tool-hand tool-connect tool-mind tool-document tool-sticky tool-table tool-section tool-path tool-ink tool-image` | 视图与工具入口。切换工具后仍需用户操作。 |
| 脚本 | `shape-process shape-decision shape-triangle add-node add-text add-section` | `shape.create` 的三种形状、`text.create`、`section.create`，按给定世界坐标创建。 |
| 工作台 | `tool-text tool-element-notes board-notes` | 分别用 `tool.text`、`notes.selection`、`notes.panel`。`note.set` 可以直接写支持备注的目标。 |
| 工作台 | `duplicate edit` | `selection.duplicate` 复制工作台选区，`selection.edit` 打开所选对象或表格的编辑入口。按坐标复制单个元素用 `element.duplicate`。 |
| 部分 | `delete` | `element.remove`、`topic.remove`、`range.clear` 和 `link.unpin` 分别处理明确目标。禁止直接删除当前入口，不提供不区分目标的删除选区请求。 |
| 脚本 | `shape-solid shape-dashed` | 用 `line.create` 创建无箭头直线，`link.pattern` 指定实线或虚线。 |
| 部分 | `shape-rectangle` | `shape.create` 的 `rect` 使用流程节点样式，和原型矩形的圆角、填充不同。 |
| 待补 | `shape-circle shape-capsule` | 脚本的形状创建命令没有圆形或胶囊预设。 |
| 手动 | `shape-outline` | 切换原型绘制工具当前的边框样式。 |
| 脚本 | `shape-line shape-arrow wrap-section` | `line.create` 指定端点和箭头。`section.wrap` 包围指定的有尺寸对象。 |
| 工作台 | `select-section-contents` | `view.section` 选中当前区域内对象。 |
| 工作台 | `convert-text convert-markdown` | `selection.convertText`、`selection.convertMarkdown` 原位转换。用 `card.fromText`、`map.fromDocument`、`document.fromBranch` 可生成副本并保留原件。 |
| 工作台 | `cut copy-markdown save desktop-open desktop-save-as mind-export-svg mind-export-pdf mind-export-pptx` | `clipboard.cut`、`clipboard.branch`、`file.save`、`desktop.open`、`desktop.saveAs` 与 `export.*` 均须单独确认。 |
| 手动 | `tool-multi tool-shapes tool-calculator tool-timer tool-gantt tool-todo tool-tier select-all cancel context-menu desktop-file project-new desktop-export desktop-legacy-open practice-start window-close desktop-minimize desktop-maximize` | 保留工具面板、全选、浏览文件、练习、窗口和工程生命周期控制。后续可单独评估可撤销的选区操作。 |
| 手动 | `pan drag-snap toggle-mind-properties theme-toggle theme-system frame-debug settings shortcut-settings fullscreen zen-mode connect-snap` | 全屏、禅模式、窗口偏好、调试、吸附和手势由用户决定。 |
| 脚本 | `front back ungroup` | `element.order` 支持顶层和底层。用 `group.release` 解组。 |
| 脚本 | `group lock left center right top middle bottom layout` | `group.create`、`layout.arrange`、`layout.flow` 操作 2 至 8 个对象。用 `element.lock` 单独锁定。 |
| 脚本 | `forward backward distribute-x distribute-y` | `element.order` 上移或下移一层。`layout.arrange` 支持 3 至 8 个元素等距分布。 |
| 脚本 | `same-width same-height same-size stack-x stack-y` | `layout.arrange` 以首个框的尺寸为准，统一宽高或等距排成一行、一列。 |
| 工作台 | `layout-downstream` | `layout.downstream` 打开后续节点排列预览。 |
| 手动 | `unlock-all enter` | 解除保护、进入组内编辑保留人工控制。 |
| 脚本 | `connect-routing-straight connect-routing-orthogonal connect-routing-curve connect-arrow-*` | `link.route` 指定路线并保留拐点，`link.unpin` 清除拐点，`link.arrow` 修改箭头方向。 |
| 脚本 | `downstream rebind-from rebind-to` | `shape.create` 与 `link.create` 创建后续节点和连线。`link.bind` 可单独指定端点、节点和端口。 |
| 脚本 | `picture-node node-image remove-node-image add-waypoint detach-from detach-to connect-routing-auto connect-linePattern-* connect-arrowhead-*` | `shape.create` 和 `node.image` 使用现有图片或移除配图。新增文件须先确认 `import.image`。`link.waypoint`、`link.detach`、`link.route`、`link.pattern`、`link.head` 编辑路线和样式。 |
| 脚本 | `mind-child mind-edit mind-fold mind-complete outline-complete map-layout-*` | 主题创建、正文替换、折叠、任务切换和整图布局，分别用 `topic.create`、`content.set`、`topic.fold`、`task.toggle`、`map.layout`。 |
| 脚本 | `mind-sibling mind-before mind-up mind-down mind-whole outline-indent outline-outdent` | 用 `topic.create`、`topic.parent`、`topic.sibling`、`topic.move` 在同级前后或父子级之间调整。`view.select` 可选整图。 |
| 部分 | `outline-toggle outline-locate` | `view.outline` 打开指定主题，`view.locate` 定位。退出大纲仍由操作者决定。 |
| 脚本 | `mind-outline topic-align-* branch-layout-* map-skin-* map-theme-*` | `topic.import` 接受缩进大纲。`topic.align`、`branch.layout`、`map.skin`、`map.theme` 设置外观与布局。 |
| 脚本 | `outline-find` | `view.outline(topic, "关键词")` 打开大纲并搜索标题和备注。`topic.find` 取分支内精确匹配的唯一主题。 |
| 工作台 | `mind-add-time` | `timeline.add` 打开所选时间轴的时间点编辑。 |
| 手动 | `mind-done mind-parent mind-root outline-close outline-extend-up outline-extend-down outline-first outline-last` | 退出编辑、返回上级或中心主题和大纲光标导航。 |
| 脚本 | `format-bold format-italic format-underline format-strike format-left format-center format-right format-larger format-smaller` | `document.format` 切换局部强调，`range.format` 设表格格式。`text.style` 调整文字和卡片，`fontDelta` 增减字号。具体支持的属性按目标类型区分。 |
| 脚本 | `format-paragraph format-quote format-bullet format-number format-h*` | `document.format` 可对 Markdown 文档指定文字区间和段落类型。 |
| 脚本 | `move-* jump-*` | `element.shift` 用相对步长平移 1 至 8 个对象，`element.move` 设置绝对坐标。 |
| 手动 | `topic-Left topic-Right topic-Up topic-Down cell-Left* cell-Right* cell-Up* cell-Down* extend-* cell-next cell-previous` | 键盘导航和扩选留给操作者。不要求脚本合成按键。 |
| 脚本 | `row-select col-select table-fill-down table-fill-right` | `view.range` 选择明确的行或列，`range.down`、`range.right` 复制首行或首列。 |
| 脚本 | `row-before row-after row-delete col-before col-after col-delete row-back row-forward col-back col-forward col-asc col-desc col-asc-all col-desc-all table-fit-both table-reset` | 用 `table.insert`、`column.insert`、轴移动与删除、`table.sort`、`table.fit`、`style.reset`。危险参数的校验见复查。 |
| 脚本 | `row-fit row-even col-fit col-even` | `row.fit`、`row.even`、`column.fit`、`column.even` 分别按选区调整单轴。 |
| 脚本 | `path-edit path-insert path-convert path-close image-ratio image-restore image-shadow` | `path.vertex`、`path.insert`、`path.curve`、`path.close` 修改路径。`image.ratio`、`image.restore`、`image.shadow` 修改图片。 |
| 脚本 | `image-rotate paper-*` | `element.rotate` 用角度设置支持旋转的图片，`style.set` 用颜色设置便签底色。 |
| 工作台 | `ink-pen ink-thin ink-thick ink-swatch-*` | `ink.pen`、`ink.thin`、`ink.thick`、`ink.颜色十六进制值` 选择工具栏预设。编辑已有笔迹用 `ink.style`。 |
| 手动 | `path-finish path-cancel ink-pencil ink-fountain ink-brush ink-marker ink-highlighter ink-eraser ink-laser ink-finger` | 在绘制会话中切换笔型、橡皮和手指书写。激光笔的演示轨迹仅在当前窗口显示。 |
| 工作台 | `open` | `import.project` 由平台提供文件选择。 |
| 脚本 | `layer-lock layer-hide layer-locate` | `element.lock`、`view.hide`、`view.locate` 作用于明确目标。 |
| 工作台 | `layer-show-all` | `view.showAll` 恢复当前窗口全部隐藏图层。 |
| 手动 | `toggle-layers layer-unlock layer-newer layer-older` | 图层面板显隐、分页与解除锁定。 |

## 如何复核

在仓库根目录运行 `node --test tests/interaction-coverage.test.ts`，检查四种平台的命令是否有缺项、重复、过期条目或统计偏差。新增预设还要人工复核对应的通配行是否适用。

# 画板脚本与人工操作对照

这份清单对应 `87bca8d9` 的[快捷命令目录](../app/shortcut-commands.ts)、[脚本命令目录](../features/interaction-catalog.ts)和[工作台请求](../features/interaction-host.ts)。按最终能完成的编辑归类。修复顺序和具体复现见[联动复查与下一轮计划](Interaction-Review.md)，当前能用的语法见[脚本手册](Scripting.md)。

### 基线以后的补充

表格逐轴适应和均分用 `row.fit`、`column.fit`、`row.even`、`column.even`。按首行或首列填充用 `range.down`、`range.right`。下方对照数量保留原复查的口径。

另增 2 至 8 个元素的分组、排列和分布、逐层调整、区域框、自由连线、端口与拐点、分支布局、主题查找、配色、图片节点及路径编辑。可直接运行[排列、连线与分组示例](Scripting.md#示例七排列连线与分组)。

[文档与脑图示例](Scripting.md#示例八从文档生成脑图)涵盖大纲导入与分支转换。可对选定 Markdown 源文设置段落和行内格式。表格用 `view.range` 选中连续区域。工作台另支持保存、桌面文件、剪切、复制分支、脑图导出、区域内容、时间点、后续排列预览和恢复隐藏图层。文档转换保留原件，时间点和后续排列仍需用户确认。

## 怎么读

| 分类 | 桌面命令 ID | 四种配置去重后的 ID | 判断依据 |
| --- | ---: | ---: | --- |
| 脚本 | 60 | 60 | 给定明确目标、参数和权限，已有对应的领域操作。仍有复查列出的边界问题 |
| 工作台 | 30 | 30 | 脚本可以发起独立请求，平台处理实际操作，用户仍可取消 |
| 部分 | 60 | 64 | 能实现部分效果，目标类型、批量、选区或参数存在差距 |
| 待补 | 81 | 82 | 尚无直接等价操作，按使用场景决定补领域命令或工作台请求 |
| 手动 | 57 | 61 | 本轮建议保留人工控制，含导航、工具会话、保护和窗口操作 |
| 合计 | 288 | 297 | `desktop` 288、`web` 283、`native` 275、`android` 283 个 ID |

同一个动作在不同平台可以有不同 ID，多个预设也可共用一条脚本命令。表中数量仅用于定位和检查遗漏，不能当成功能完成率或自动化通过率。这里核对了源码注册项。属性面板、菜单专有操作、手势和平台文件对话框还需单独核对。建议先检查表格编辑、连线、脑图属性、甘特图和资源管理，再覆盖其他面板。

## 逐项查找

下表按命令 ID 分组，空格分隔各项，末尾的 `*` 匹配该前缀下所有 ID。脚本函数的参数和授权限制见手册。表内「待补」和「手动」是规划决定。

| 分类 | 快捷命令 ID | 等价入口或待办 |
| --- | --- | --- |
| 工作台 | `undo redo copy paste copy-board-markdown download-attachment` | `history.*`、`clipboard.*` 以及 `attachment.save`，单独确认。剪贴板使用当前选区。 |
| 工作台 | `project-open project-export-editable project-export-markdown project-export-png project-export-html import-markdown mind-import-file project-export desktop-share` | 用 `board.request` 请求导入、导出或打开共享面板，平台决定是否可用。 |
| 工作台 | `fit zoom-in zoom-out zoom-reset tool-select tool-hand tool-connect tool-mind tool-document tool-sticky tool-table tool-section tool-path tool-ink tool-image` | 视图与工具入口。切换工具后仍需用户操作。 |
| 脚本 | `shape-process shape-decision shape-triangle add-node add-text add-section` | `shape.create` 的三种形状、`text.create`、`section.create`，按给定世界坐标创建。 |
| 部分 | `tool-text tool-element-notes board-notes` | `text.create` 可建文字，`note.set` 能写支持该字段的对象。无底色便签与纯文字的属性不同，画板级备注管理也待补。 |
| 部分 | `duplicate delete edit` | `element.duplicate` 只复制带位置的可用元素且去除联动配置。删除按目标区分 `element.remove`、`topic.remove`、`range.clear`。编辑按字段开放。 |
| 待补 | `shape-line shape-arrow wrap-section select-section-contents convert-text convert-markdown` | 缺自由端点直线与箭头、包围选区、框内对象集合、对象和文档转换。 |
| 待补 | `cut copy-markdown save desktop-open desktop-save-as mind-export-svg mind-export-pdf mind-export-pptx` | 建议增加单独确认的请求。整板 Markdown 与复制某个分支语义不同，打开工程副本也不同于直接打开原文件。 |
| 手动 | `tool-multi tool-shapes select-all cancel context-menu desktop-file project-new desktop-export desktop-legacy-open practice-start window-close desktop-minimize desktop-maximize` | 保留工具面板、全选、浏览文件、练习、窗口和工程生命周期控制。后续可单独评估可撤销的选区操作。 |
| 手动 | `pan drag-snap toggle-mind-properties theme-toggle theme-system frame-debug settings shortcut-settings connect-snap` | 窗口偏好、调试、吸附和手势继续由用户决定。 |
| 脚本 | `front back ungroup` | `element.order` 支持顶层和底层。用 `group.release` 解组。 |
| 部分 | `group lock left center right top middle bottom layout` | `group.create` 组合两个元素，`element.lock` 单独锁定，`layout.arrange` 对齐两个元素，`layout.flow` 整理 2 到 8 个流程节点。 |
| 待补 | `forward backward distribute-x distribute-y layout-downstream` | 缺单对象逐层调整、三个及以上对象的等距分布和沿后续节点排列。目录中的「对齐或分布」需要校正。 |
| 手动 | `unlock-all enter` | 解除保护、进入组内编辑保留人工控制。 |
| 脚本 | `connect-routing-straight connect-routing-orthogonal connect-routing-curve connect-arrow-*` | `link.route` 指定路线并重置拐点，`link.arrow` 修改箭头方向。 |
| 部分 | `downstream rebind-from rebind-to` | 可组合 `shape.create` 与 `link.create`。`link.reconnect` 同时重设两端，限图形的东、西端口。 |
| 待补 | `picture-node node-image remove-node-image add-waypoint detach-from detach-to connect-routing-auto connect-linePattern-* connect-arrowhead-*` | 缺图片节点、手调拐点、单端脱离、自动选路、线型和箭头外形。 |
| 脚本 | `mind-child mind-edit mind-fold mind-complete outline-complete map-layout-*` | 主题创建、正文替换、折叠、任务切换和整图布局，分别用 `topic.create`、`content.set`、`topic.fold`、`task.toggle`、`map.layout`。 |
| 部分 | `mind-sibling mind-before mind-up mind-down mind-whole outline-toggle outline-locate outline-indent outline-outdent` | 已知父项与目标时可创建或 `topic.move`，已有 `view.select`、`view.outline`、`view.locate`。缺通用的父项、同级引用和大纲视图切换参数。 |
| 待补 | `mind-outline outline-find topic-align-* mind-add-time branch-layout-* map-skin-* map-theme-*` | 粘贴导入、查找主题或备注、节点对齐、时间点、分支独立布局与继承、节点形状与配色。 |
| 手动 | `mind-done outline-close outline-extend-up outline-extend-down outline-first outline-last` | 退出编辑和大纲光标导航。 |
| 部分 | `format-bold format-italic format-underline format-strike format-left format-center format-right format-larger format-smaller` | 表格格式可用 `range.format`，部分元素支持 `style.set`。富文本的局部选区和字号增量缺统一操作。 |
| 待补 | `format-paragraph format-quote format-bullet format-number format-h*` | 缺段落、引用、列表与标题层级的结构编辑。 |
| 部分 | `move-* jump-*` | 可用 `element.move` 按坐标移动可用对象。多选和平移步长仍依赖调用者。 |
| 手动 | `topic-Left topic-Right topic-Up topic-Down cell-Left* cell-Right* cell-Up* cell-Down* extend-* cell-next cell-previous` | 键盘导航和扩选留给操作者。不要求脚本合成按键。 |
| 部分 | `row-select col-select table-fill-down table-fill-right` | `table.row` 和 `table.column` 返回可用范围，未直接改变界面选区。固定值填充和区域复制已有，缺以首行或首列作种子的批量填充。 |
| 脚本 | `row-before row-after row-delete col-before col-after col-delete row-back row-forward col-back col-forward col-asc col-desc col-asc-all col-desc-all table-fit-both table-reset` | 用 `table.insert`、`column.insert`、轴移动与删除、`table.sort`、`table.fit`、`style.reset`。危险参数的校验见复查。 |
| 待补 | `row-fit row-even col-fit col-even` | 缺选定行高或列宽的单独适应与均分。整表适应会同时改变两轴。 |
| 待补 | `path-edit path-insert path-convert path-close image-ratio image-restore image-shadow` | `path.create` 能新建路径。已有路径的点编辑、闭合变更和图片专属属性仍需补齐。 |
| 脚本 | `image-rotate paper-*` | `element.rotate` 用角度设置支持旋转的图片，`style.set` 用颜色设置便签底色。 |
| 部分 | `ink-pen ink-thin ink-thick ink-swatch-*` | `ink.create` 可选择笔迹宽度、颜色并输入压力，未映射当前工具预设或笔迹局部编辑。 |
| 手动 | `path-finish path-cancel ink-highlighter ink-eraser ink-finger` | 暂留在绘制会话。若需擦除已有笔迹，应按几何范围生成可预演的编辑。 |
| 部分 | `open layer-lock layer-hide layer-locate` | 其他平台另有这些 ID。近似入口为 `import.project`、`element.lock`、`view.hide`、`view.locate`，平台和目标限制需核对。 |
| 待补 | `layer-show-all` | 缺恢复当前窗口全部隐藏对象的配对操作。 |
| 手动 | `toggle-layers layer-unlock layer-newer layer-older` | 图层面板显隐、分页与解除锁定。 |

## 如何复核

在仓库根目录用 Node.js 的 ES 模块模式运行下列检查，会报告缺项、重复归类和已经不存在的 ID。新增预设还要复核对应的通配行是否适用。

```js
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {shortcutCommands} from "./app/shortcut-commands.ts";

const text = readFileSync("docs/Script-Coverage.md","utf8");
const rows = [...text.matchAll(/^\| (脚本|工作台|部分|待补|手动) \| `([^`]+)` \|/gm)]
  .flatMap(([,type,list]) => list.split(" ").map(pattern => ({type,pattern})));
const groups = ["desktop","web","native","android"].map(p => shortcutCommands(p));
const ids = [...new Set(groups.flat().map(c => c.id))];
const matches = (id,p) => p.endsWith("*") ? id.startsWith(p.slice(0,-1)) : id === p;
for (const {pattern} of rows) assert(ids.some(id => matches(id,pattern)),pattern);
for (const set of [groups[0].map(c => c.id), ids]) {
  const counts = {};
  for (const id of set) {
    const hits = rows.filter(r => matches(id,r.pattern));
    assert.equal(hits.length,1,id);
    const {type} = hits[0];
    counts[type] = (counts[type] ?? 0) + 1;
  }
  console.log(set.length,counts);
}
```

# 排期、日历和跨图任务

## 先选任务来源

| 需求 | 写入 | 核对 |
| --- | --- | --- |
| 项目有独立的行、日期轴和依赖 | `create.value.kind:"gantt"` 建图，`ganttTask` 改一行 | `inspect 文件 --kind ganttTask` 看有效日期、汇总、冲突，`--id 图ID` 读原始 `tasks` |
| 已有脑图，需要按时间看同一批主题 | 保持主题树，`topic.fields` 改 `date`、`endDate`、`task`，无需再建图 | `read 文件 --map 图ID --tasks --ids --depth all`。[时间轴和脑图甘特图](mindmap.md) |
| 显示全板任务或限定分支的投影 | 支持的后端用 `control`，`config:{"version":1,"kind":"gantt"}`。省略 `target` 和 `aliases` 跟随可见任务 | `inspect 文件 --kind interaction`。实际对象为带 `interaction` 的形状，修改任务源。见[控件示例](../examples/components.json) |
| 在几种对象中跟踪同一件事 | `taskLink` 连接原生任务，联动名称、日期、负责人、进度 | `inspect 文件 --kind taskLink` 比对 `linkId`。多处同名不能证明绑定 |
| 月历、纪念日或普通清单 | `create.value.kind:"calendar"`，`update` 按字段编辑 | `read 文件 --calendar 日历ID` 分开查看标注、日程和任务 |

操作前查 `tools --op taskLink` 等对应能力。实时用 `canvas_read` 的 `detail:"context"` 加同名 `kind`，完整对象用 `{"detail":"full","ids":["month"]}`。普通日历、含标注的日历、独立甘特图或原生任务关系分别需要文档版本 11、12、13，混合画板由引擎选版本。

## 创建与核对

[冬季书市操作数组](../examples/linked-plan.json)从空板创建脑图、流程节点与绑定线、独立甘特图和日历。磁盘 `new 文件 --ops linked-plan.json --check` 或实时 `canvas_plan` 用同一个数组，实时确认后再 `canvas_edit`。在非空板上先检查对象 ID、主题 ID、任务 ID 和空位。

```powershell
$ex = 'skills/mg-canvas-diagrams/examples'
$tool = Join-Path $ex 'mgcanvas.py'
$board = '冬季书市.mgcanvas'
python -X utf8 $tool --repo . new $board --ops "$ex/linked-plan.json" --check
if ($LASTEXITCODE) { throw '建图失败' }
python -X utf8 $tool read $board --ids
python -X utf8 $tool read $board --calendar month --month 2026-12
python -X utf8 $tool --repo . inspect $board --kind taskLink
```

期望「嘉宾邀请」在 `plan/invite`、`contact/node`、`schedule/guests` 和 `month` 下生成的日程键共享一个 `linkId`。负责人程欢，进度 60%，12 月 10–14 日。当天另有普通清单和标注。`read --calendar` 需要日历对象 ID，`--month` 可省略以跨月读取。按起始日期筛选，按有记录的日期分页，`--limit` 限天数，`nextOffset` 给下一个 `--offset`。`displayMonth` 是画板保存的显示月份。

## 任务绑定

用对象 `id` 和本地 `key` 精确定位。脑图用主题 ID，普通无图流程节点用 `node`，独立甘特图用任务 ID，日历用回读的日程键。`linkId` 是关联组，`group` 也可能指画布分组，不能互换。解绑后仍有数据的日历或流程任务可能没有 `linkId`。

| `taskLink.action` | 除 `id,key` 外传入 | 结果 |
| --- | --- | --- |
| `bind` | `targetId,targetKey,keep` | 合并两个已有位置。先比较数据，明确保留 `source` 或 `target`。两侧都有绑定组时先解决冲突 |
| `calendar` | `targetId,day` | 在目标月历添加关联日程，`day` 用 YYYY-MM-DD。回读新键 |
| `gantt` | `targetId` | 在目标独立甘特图添加一行，回读行 ID |
| `complete` | `completed:true` 或 `false` | 完成或重开，汇总分支会影响下级。重开不恢复原来的部分进度 |
| `detach` | 无 | 解除本处，保留各处当前内容 |

用可见、未锁定、未分组的对象。每个关联组在一张图中只能出现一处，最多一个汇总分支，禁止循环汇总。日历任务需要开始日期。不要手写 `taskLinks` 或同时给多个位置写入矛盾数据。用一次编辑改任务源，再检查所有关联处。

例如将示例的嘉宾邀请改到 12 月 12–16 日，保留负责人和完成度。以下三个数组分别用于更新、预览和确认。磁盘先 `inspect` 取得 `revision`，用 `apply 文件 --rev 修订 --ops 数组文件`，每次取最新修订。实时每次写操作使用独立 `operationId`。

```json
[{"op":"ganttTask","id":"schedule","taskId":"guests","fields":{"date":"2026-12-12","endDate":"2026-12-16"}}]
```

```json
[{"op":"resolveGanttDependencies","id":"schedule","preview":true}]
```

```json
[{"op":"resolveGanttDependencies","id":"schedule","preview":false}]
```

核对预览的 `count`、变动和 `truncated`，符合意图才在预览的同一修订应用。确认席位应顺延到 17 日，展馆布置到 18–20 日。这里 19 日的「开幕」是手填标注，早于布展结束。即使依赖冲突数为零也应提示这处业务冲突，保留原标注，按用户要求再调整。`preview:true` 只预演该操作，混入同批的其他编辑仍会提交。脑图对应 `resolveTopicDependencies`。

## 排期字段和日历编辑

- **独立甘特图**。`date` 单独表示里程碑，`endDate` 包含末日。都省略表示未排期。`progress` 为整数 0–100。`parentId` 引用父行，子树连续排列。汇总行按子任务计算。`predecessors` 用同图存在且互异的 ID，不能成环。单行可选字段用 `null` 清除，`date:null` 也清结束日。增删行先读全部 `tasks`，合并后 `update`，同步检查依赖、绑定和高度。建议宽度从 1040 起，高度预留 152 加每行 38，实际看渲染。组内行编辑传直接父组 `group`。
- **脑图**。`topic.fields.task` 整体替换，保留原有负责人和前置列表。部分进度为 1–99，完成与重开用 `setTopicCompletion`。已有 `work` 和脚本映射按原数据保留。
- **日历标注**。`{"op":"update","id":"month","fields":{"holidays":{"2026-12-10":"启动会","2026-12-19":null}}}` 按日期合并，单行最多 32 个 UTF-16 单元，空串或 `null` 清除。翻月只改 `month`。
- **普通日程**。用 `inspect 文件 --id month` 读全板中这一张日历。`entries` 整体替换，保留其他月份、每行顺序和 `✓ 🔵` 等标记。按换行分隔，每天最多 4000 个 UTF-16 单元，删除空日键。`read --calendar` 的 `days` 是查询结果，不能直接写回。绑定任务按本地键处理，改普通文字不会移动它们。
- **交付**。保存并重开工程，检查同日其他记录、跨月日期、任务依赖和实际可读性。独立甘特图展开后可在工作台导出 SVG 或 CSV。

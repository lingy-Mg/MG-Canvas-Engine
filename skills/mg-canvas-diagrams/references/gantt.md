# 在画布上放置甘特图

用户要能单独移动、连线和编辑的排期图时，用原生 `gantt`。沿用已有脑图的主题排期时，见[脑图排期](mindmap.md)。先用 `tools --op ganttTask` 确认后端支持独立组件。旧后端不能打开含此对象的工程。

## 创建与核对

磁盘 `apply` 和实时 `canvas_edit` 可用同一组操作。位置和宽高为整数世界坐标。每张图有自己的任务 ID，子任务紧跟父项及同级前序分支。宽度建议从 1040 起，高度建议按每行 38、标题和表头表尾共 152 计算。

```json
[
  {"op":"create","value":{"kind":"gantt","id":"schedule","at":{"x":0,"y":0},"width":1040,"height":266,"rotation":0,"title":"冬日书房","tasks":[
    {"id":"shelves","text":"书架制作与进场","owner":"周然","date":"2026-12-19","endDate":"2026-12-25","progress":35},
    {"id":"stock","text":"图书上架","date":"2026-12-26","endDate":"2026-12-29","predecessors":["shelves"]},
    {"id":"open","text":"开馆","date":"2026-12-30","predecessors":["stock"]}
  ]}}
]
```

- `date` 单独出现表示里程碑，`endDate` 表示含首尾的任务，两者省略表示未排期。进度是 0 至 100 的整数。父项用 `parentId` 关联，汇总日期和进度从子任务派生。前置 ID 必须在同图存在，不能重复或成环。
- 查 `inspect 文件 --kind ganttTask` 或实时 `canvas_read` 的 `detail:"context",kind:"ganttTask"`，核对有效进度、起止日期与冲突。用 `inspect 文件 --id schedule` 读取原始对象。增删行先读回完整 `tasks`，在同一修订下用 `update` 整体替换并调整高度，删除时清理失效的依赖。
- 改单行可提交 `{"op":"ganttTask","id":"schedule","taskId":"shelves","fields":{"endDate":"2026-12-27","progress":55}}`。可选字段传 `null` 清除，清除开始日期会一并清除结束日期。分组成员要带直接父组 `group`。
- 单独提交 `{"op":"resolveGanttDependencies","id":"schedule","preview":true}` 查看影响。预览只约束这一项，批次内其他编辑仍会提交。确认后在同一修订下换新操作 ID，提交 `preview:false`。再读回日期并用 PNG 核对。工具返回总数和最多 100 项变动。独立 SVG、CSV 在工作台「展开」中导出。

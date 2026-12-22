# 工作台界面语言

在「设置 → 画布 → 外观 → 界面语言」选择简体中文或 English。网页版从右上角「视图」进入。设置搜索支持输入「语言」、English 或 language。首次使用默认简体中文。

切换在当前窗口内生效，保留画板文字、选区、视角和撤销记录。偏好保存在当前浏览器来源或桌面应用的本地存储中，不写入 `.mgcanvas`，也不会同步给协作者。存储不可写时，本次选择在当前窗口内仍然有效。遇到不支持的语言值或首次加载英文资源失败时使用简体中文。

## 范围与实现

- 两个语言值为 `zh-CN` 和 `en`。工作台菜单、工具栏、设置、属性、快捷键、编辑提示及组件面板共用语言状态。画板内容、示例、文件名、用户脚本、历史公告和帮助文档保持原文。系统对话框和底层诊断可能使用各自的语言。
- `app/workspace-language.ts` 负责读取偏好和异步切换，只在需要英文时加载本地 `english.js`。静态网页和桌面前端将它单独打包。单文件预览把词表随文件带走，离线也能切换。单文件体积因此增加。
- `app/i18n.ts` 只负责界面文字。React 订阅同一个语言值，其他界面在切换时刷新标签、设置搜索索引和快捷键说明。延迟加载的组件工作台复用已加载的词表。切换不重建编辑器、不写文档历史。
- 新增静态文案可用 `tr("界面语言")`，键取自 `app/english.ts`。对内置选项列表可使用 `optionLabel`。保留命令、选项和数据的原始 ID。不要翻译用户输入或依靠显示文字判断业务逻辑。动态句子应保留命名占位符，按各语言的语序填写。
- 高频提示在 `app/chrome-text.ts` 等模块中用 `localized` 预先生成。只对模块级、形状固定的表使用此函数，随语言变更批量刷新。绘制、拖动、缩放和命中测试不做词表查找，不扫描 DOM。

## 回归验证

1. 运行 `node --test tests/language.test.ts` 检查语言白名单、存储失败、异步切换、词条、搜索缓存和快捷键。
2. 运行 `npm run build` 和 `python scripts/check-language.py`。Chrome 同时验证网页与离线入口、按需请求、切换前后画板和历史、组件工具栏、刷新恢复和窄屏。该检查已纳入 `npm run verify`。
3. 做性能对照时先保存修改前的单文件预览。在相同的 Chrome 环境中，用同一画板比较以下两次运行的单帧工作时间中位数 `workMedian`、第 95 百分位 `workP95` 和帧间隔的第 95 百分位 `p95`。时间单位为毫秒。另行记录初始脚本和独立词表字节数，区分首次切换与连续编辑的开销。

```sh
python scripts/bench-zoom-cycle.py docs/fixtures/Book-Swap.mgcanvas before.html dist/Canvas-M5BE-Preview.html --cycles 3 --runs 2
python scripts/bench-zoom-cycle.py docs/fixtures/Book-Swap.mgcanvas dist/Canvas-M5BE-Preview.html --language en --cycles 3 --runs 2
```

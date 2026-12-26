# 工作台界面语言

轻量模式在「设置 → 语言」选择简体中文或 English，专业模式在「设置 → 常用设置 → 界面语言」切换。网页版点右上角齿轮进入。设置搜索支持输入「语言」、English 或 language。首次使用默认简体中文。

切换在当前窗口内生效，保留画板文字、选区、视角和撤销记录。偏好保存在当前浏览器来源或桌面应用的本地存储中，不写入 `.mgcanvas`，也不会同步给协作者。存储不可写时，本次选择在当前窗口内仍然有效。存储不可读或语言值无效时使用简体中文。

## 启动与切换

- 只支持 `zh-CN` 和 `en`。工作台菜单、工具栏、设置、属性、快捷键、编辑提示及组件面板共用语言状态。画板内容、示例、文件名、用户脚本、历史公告和帮助文档保持原文。系统对话框和底层诊断可能使用各自的语言。
- 主入口在初始化界面常量前读取一次本机偏好，直接按该语言生成首屏。两种语言启动和切换都不请求单独的词表。延迟加载的组件工作台从页面继承当前语言，桌面共享模块使用主入口的语言状态。
- `scripts/build-language.mjs` 在构建时解析转译后的代码，把静态 `tr("界面语言")` 编译成根据当前语言选择中英文的表达式。每个模块只带所需文案。英文文本会占用部分脚本空间，启动时无需解析完整的键值词表。离线预览将组件工作台保存在不执行的内联脚本块中，首次使用时才为其创建模块地址，加载结束即释放地址。
- 新增静态文案时更新 `app/english.ts`，在代码中直接调用 `tr` 并使用字面量。动态选项名称用 `optionLabel`，在构建脚本的 `optionDictionary` 登记其内置数据源。保留命令、选项和数据的原始 ID。不要翻译用户输入或依靠显示文字判断业务逻辑。动态句子应保留命名占位符，按各语言的语序填写。
- 只对模块级、形状固定的表使用 `localized`。高频提示在 `app/chrome-text.ts` 等模块中预先生成。语言变化时按依赖顺序更新这些表与控件文案，保留编辑会话。设置项在首次搜索时才生成索引。固定图标由构建脚本内联到 HTML，切换语言时无需重建。手写、连线和便签的辅助工具栏保留定位容器，首次展开时挂载内部控件，后续复用。绘制、拖动、缩放和命中测试均不查询词表。

## 回归验证

运行 `node --test tests/language.test.ts` 检查语言白名单、存储失败、同步切换、文案编译、搜索缓存和快捷键。运行 `npm run build` 和 `python scripts/check-language.py` 检查网页与离线入口、首次显示的语言、网络请求、切换前后画板和历史、组件工具栏及窄屏。手动运行 `npm run verify:full` 也会执行这两项检查。

### 启动对照

保存加入多语言之前的构建目录，下例记为 `before/dist`。在同一台机器上用相同依赖构建两版。网页和离线入口使用 `npm run build`，桌面前端还需 `npm run desktop:assets`。

```sh
python scripts/bench-language-startup.py before/dist dist --entry app --runs 20 --trace dist/qa/language/startup-app.jsonl
python scripts/bench-language-startup.py before/dist dist --entry desktop --runs 20 --trace dist/qa/language/startup-desktop.jsonl
python scripts/bench-language-startup.py before/dist dist --entry offline --runs 20 --trace dist/qa/language/startup-offline.jsonl
```

脚本用 Chrome 独立浏览器上下文，交替打开原版、中文、英文。第一组预热数据不计入统计。网页与桌面前端资源由内存服务器提供。桌面前端复用 `check-react-browser.py` 的 Windows 模拟接口，在已看过新手引导的空白画板上测量，并检查已挂载 Windows 界面。网页与离线入口使用默认示例画板，离线入口直接打开单文件。每次记录以下指标，并按 H 键验证平移工具可用。

| 字段 | 含义 |
|---|---|
| `paint` | 从导航开始到主画布首次填充的毫秒数 |
| `ready` | 首次填充后，画布工具、编辑接口可用且挂载点可交互的首个动画帧时间，单位为毫秒 |
| `fcp` | 浏览器首次内容绘制时间，单位为毫秒 |
| `script` | 进入可交互状态后再等 120 毫秒读取的累计脚本执行毫秒数 |
| `heapMiB` | 强制回收后仍在使用的 JavaScript 堆大小，单位为 MiB |

对照时同时记录入口文件大小，观察中位数、P95 和多轮波动。该测量覆盖浏览器中的前端启动，不包含原生进程创建、WebView2 初始化、真实网络下载和设备输入延迟。

### 连续缩放

在相同的 Chrome 环境中，用同一画板比较单帧工作时间中位数 `workMedian`、第 95 百分位 `workP95` 和帧间隔第 95 百分位 `p95`。时间单位为毫秒。

```sh
python scripts/bench-zoom-cycle.py docs/fixtures/Book-Swap.mgcanvas before/dist/Canvas-M5BE-Preview.html dist/Canvas-M5BE-Preview.html --cycles 3 --runs 2
python scripts/bench-zoom-cycle.py docs/fixtures/Book-Swap.mgcanvas dist/Canvas-M5BE-Preview.html --language en --cycles 3 --runs 2
```

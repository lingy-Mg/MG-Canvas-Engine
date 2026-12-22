# 离线 JavaScript 与 TypeScript 解释器

画板程序使用 QuickJS 在 WebAssembly 内执行。浏览器、离线工作台和 Node 共用 [js-engine.ts](../features/js-engine.ts)。QuickJS 二进制随依赖打进本地工作台。加载模块时不会下载解释器或用户声明的包。只有运行或预演时才需要初始化 WASM。

## 入口和数据流

1. 保存程序时调用 `checkJS`。Sucrase 去除 TypeScript 类型语法，Acorn 分析静态引用和导入，再校验模块闭包与事件包装后的语法。这一步不执行程序或模块。TypeScript 不做类型推断或类型检查。
2. 初次执行前 `await initJSEngine()`。并发调用复用同一个初始化请求。后续使用同步的 `runJS`。每次创建隔离的运行时和上下文，结束后释放它们。编译缓存只保存转换后的源码、静态分析和包装结果。多个副本可以复用同一段代码，模块变量和全局对象不会跨事件泄漏。
3. 适配器传入一份 JSON 输入快照。画板 API 的前导代码、用户程序、汇总结果的收尾代码均在 QuickJS 中运行。事件内的 `return` 可以提早结束用户代码，后续仍会收集已经完成的修改。
4. 运行结果是 JSON 数据和有限的控制台日志。解释器不接触 DOM、桌面 IPC、文件、网络、Node 的模块加载器或真实画板对象。执行返回的字段、可编辑范围、数据类型、锁定、引用和事务有效性仍由画板适配器和文档层逐一校验。预演结果不写入画板。

## 最小示例

以下代码仅演示引擎 API。在实际画板中，主程序用赋值操作对象，模块可以导出纯函数。

```ts
import {initJSEngine, checkJS, runJS} from "../features/js-engine.ts"

const order = {
  language: "ts" as const,
  source: 'import {total} from "./pricing"; return total(input.qty,input.price)',
  modules: {pricing: "export function total(n:number, price:number){return n*price}"}
}
checkJS(order)
await initJSEngine()
runJS({...order,input:{qty:4,price:15}}) // {value:60,logs:[]}
```

静态 `import` 从传入的画板模块表查找。开头的 `./` 可以省略。先匹配完整名称，再查带 `.ts` 或 `.js` 的名称。`.js` 按 JavaScript 处理，其余模块支持 TypeScript。模块名是画板内的键，不会解析为磁盘路径。每个模块在一次调用中只初始化一次。若 `math` 与 `./math.ts` 解析到同一个文件，它们也共享同一个实例。缺失、循环依赖和动态 `import()` 会报错。类型专用导入不会成为运行依赖。当前执行模型为同步事件，不等待异步任务。计时和逐帧回调由画板驱动。

`staticObjectRefs` 只记录 `canvas.get("对象")` 等确定的字面量。注释、帮助文字和动态拼接表达式不会改写。`importedModules` 提供直接依赖，供保存和复制程序时收集完整模块闭包。

## 程序画面的只读预演

调用方需要给 `canvas_snapshot` 或 `png --frames` 显式传入程序对象的 `owner` 和 `times`。普通截图只抓取当前可见画面。以 [晨星 10](fixtures/Dawn-10.mgcanvas) 为例，以下请求会按给出的顺序排出起飞、分离、回收和着陆四帧。

```json
{"owner":"launch","times":[12,17,41,60],"columns":2,"maxEdge":2048}
```

在仓库根目录可直接生成拼图。

```powershell
'{"owner":"launch","times":[12,17,41,60],"columns":2,"maxEdge":2048}' | node scripts/mgcanvas.mjs png --file docs/fixtures/Dawn-10.mgcanvas --out dist/dawn.png --frames -
```

- JS/TS 按 `event.type === "frame"` 执行。每帧从同一份文档数据和空的 `state` 开始。`event.time` 是请求的秒数，`event.playing` 默认 `true`。`duration` 和进度条按请求中的最大秒数计算。不会启动时间轴、重放 `press`、改变当前播放器或修改原稿。
- 指定 1 至 12 个秒数，每个值在 0 至 3600 之间。`events` 仅供旧版应用回放。帧代码可以修改已有非控件元素的临时外观、文字和可见性。修改数据、绑定、播放状态或新建对象会定位到失败的采样点。敏感输入不传给程序，其显示值也会遮蔽。
- 需要快速验证数字或位置时，先用 `previewAutomation` 配合 `event:"frame"`、`time` 和 `watch`。需要看遮挡、色彩或对齐时再出拼图。依赖前序事件的程序应把可复现的参数记入对象数据，或者用实时播放器和普通截图检查当前状态。

## 资源边界

| 项目 | 单次执行限制 |
| --- | --- |
| 入口或单个模块源码 | 262144 字符 |
| 依赖 | 最多 128 个模块，嵌套 16 层，含入口与包装代码共 524288 字符 |
| JSON 输入与返回 | 各 2097152 字符 |
| QuickJS 堆和栈 | 16 MiB、256 KiB |
| 解释器执行 | 工作台 60 ms，Node 离线批次 200 ms，协作式中断 |
| 日志 | 最多 32 条，每条 512 字符 |

超时或异常会丢弃该次输出，其他程序仍可运行。时间预算从进入解释器前开始，检查点由 QuickJS 调用。解析、转译、输入准备和文档提交另计。解释器在调用线程上同步运行，预算不构成硬实时保证。运行时日志和临时变量不会自动持久化。

## 构建和复查

桌面与 Android 的内容安全策略允许 `'wasm-unsafe-eval'` 加载本地编译的 WebAssembly，保持禁用宿主 JavaScript 的动态求值。未开放外部脚本、远程模块、网络域名或系统权限。受宿主环境限制不能创建 WebAssembly 时会报告初始化错误，不回退到浏览器直接执行用户源码。

```powershell
node --test tests/js-engine.test.ts tests/dawn-js.test.ts tests/app-snapshot.test.ts
python -X utf8 scripts/check-js-engine.py
npm run build
npm run check:bundle
python -X utf8 scripts/studio-js/check-dawn.py
python -X utf8 scripts/check-app-snapshot.py
```

浏览器检查使用 Chrome 和桌面、Android 两套内容安全策略，拦截所有请求并验证只读取本地入口与脚本。不能据此推断已在实体设备或 WebView2 内完成验证。依赖版本由 `package-lock.json` 固定，许可见 [第三方声明](../THIRD-PARTY-NOTICES.md)。

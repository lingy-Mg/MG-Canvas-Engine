# 画板应用演示

## 极光 08

[下载工作台导出的原生工程](../../docs/fixtures/Polaris-08.mgcanvas)。它直接使用画板路径、分组、文字、原生控件和脚本，打开后可独立运行。演示数据为虚构。选「手动回收」，在顶部时间轴第 38 至 46 秒之间开伞。

重建需要本地 Chrome、Python Playwright 和 Pillow。测试启动空白编辑器，不会操作已打开的画板。请在仓库根目录执行。

```powershell
npm run build
python -X utf8 scripts/aurora-demo/polar-live.py
node --test tests/polar-live.test.ts tests/app-snapshot.test.ts tests/app-attachments.test.ts
python -X utf8 scripts/check-app-attachments.py
python -X utf8 scripts/check-app-snapshot.py
```

[绘图程序](polar.mjs)只生成 WebMCP 草案参数。调用通用的 [sceneBuilder](../../skills/mg-canvas-diagrams/examples/native-scene.mjs) 以局部坐标定义部件。控制器和函数的初稿在 [polar.mgs](polar.mgs) 和 [polar-telemetry.mgs](polar-telemetry.mgs)。

[实时建图与验收](polar-live.py)在 Chrome 注册工具后确认 0 个对象。先用 `canvas_plan` 检查排版并跑 20 步断言，再用 `canvas_edit` 按保留编号提交。随后调用 `canvas_snapshot` 检查第 30 秒舱头、提前开伞和落地位置。根据实测结果移动时间轴、限制伞面展开高度并调整支脚挂点。仅对本次新建的画板提交修正，重复原采样并检查不等式。最后试用真实控件，写入一条记录后撤销，重开先前导出的工程并复跑断言。

`dist/qa/polar/` 下的 `ops.json` 是初稿，`repairs.json` 是复查后的增量，`receipts.json` 记录实际调用结果。以 `Polaris-08.mgcanvas` 为交付物。比较 `before-opening.png` 和 `opening.png`，以及 `before-feet.png` 和 `feet.png`。可另用 `python skills/mg-canvas-diagrams/examples/sheet-probe.py dist/qa/polar/feet.png dist/qa/polar/feet.json FFD365` 读出支脚色块范围。

### Windows 工作台复测

先运行上面的 `polar-live.py`，再把包含 `mgcanvas.exe` 与 `mg-canvas-desktop.exe` 的 Windows 构建目录传给复测脚本。

```powershell
python -X utf8 scripts/aurora-demo/check-polar-desktop.py src-tauri/target/x86_64-pc-windows-msvc/release
```

脚本启动独立 WebView2 工作区，通过 stdio MCP 在空板重放 Chrome 的建图批次与修正量，分别测量第 38、40、41 秒的伞顶位置，再导出并校验工程。回执和对照图保存在 `dist/qa/polar/` 下的 `windows-receipts.json`、`windows-before.png` 和 `windows-after.png`。

## 从空白画板实时生成逐星 07

运行以下命令。需要本机 Chrome 和 Python Playwright。测试使用独立临时浏览器上下文，不接管用户正在编辑的画板。只创建一个空白文档壳，所有图形、控件、模块、组合和布局都通过工作台的 WebMCP 预演和提交。

```powershell
npm run build
python -X utf8 scripts/aurora-demo/build-live.py
node --test tests/live-lab.test.ts tests/app-layout.test.ts tests/app-compatibility.test.ts tests/module-library.test.ts
python -X utf8 scripts/check-app-layout.py
python -X utf8 scripts/check-code-library.py
python -X utf8 scripts/check-runtime-workbench.py
```

[生成器](live-lab.mjs)仅准备操作参数和断言，使用[库源码](coast-library.mgs)和[主程序](coast-flight.mgs)。[浏览器脚本](build-live.py)检查空工作台，调用 `canvas_plan`、`canvas_edit`、`canvas_view`、`canvas_read`、`canvas_snapshot`，实际操作控件并用 `canvas_history` 撤销试写。出厂工程在试写前由工作台导出，重开后再次预演。回执、操作数组、工程与截图在 `dist/qa/launch-lab/`。提交的[工程副本](../../docs/fixtures/Stella-07.mgcanvas)可直接打开。曲线和参数仅作演示。

## 旧版与兼容场景

[凌霄一号](../../docs/fixtures/Launch-Console.mgcanvas)的塔架、两段弹体、尾焰、支腿、降落伞、场景和仪表均为可编辑的原生对象。时间、速度、燃料等数值为展演数据。选「手动开伞」，启动或拖到第 31 秒，点「手动开伞」。拖到第 36 秒，点「标记此刻」和「写入画板」。任务时钟在第 6 秒归零。选中「启动发射」按 F2 可看[完整脚本](launch.mgs)，从「运行状态」点事件行号查看赋值。

[双店订货](../../docs/fixtures/Order-Workbench.mgcanvas)的两个「+ 1」主按钮使用[同一脚本](order.mgs)，每组有自己的控件和报价表。点商品、会员或数量就能试算，点「提交订单」只更新对应商品一行的三个单元格。切换另一家门店不会清空上一家的试算。

## 生成与复验

[共享组件版](../../docs/fixtures/Launch-Modules.mgcanvas)把主动画放在 [console.mgs](console.mgs)，对照卡和共用函数放在 [telemetry.mgs](telemetry.mgs)。两张卡各自推进，独立于主动画。工程只用原生画板元素、控件与脚本。数值是演示关键帧。

在仓库根目录运行。生成器仅用于首次排版。运行时直接用工程里的控件、脚本与图形。请给 `new` 指定未用过的路径。

```powershell
$demo = "dist/qa/native-launch"
$cli = "skills/mg-canvas-diagrams/examples/mgcanvas.py"
node scripts/aurora-demo/native.mjs
node scripts/aurora-demo/native.mjs --modules
node scripts/aurora-demo/orders.mjs
python -X utf8 $cli --repo . new "$demo/console.mgcanvas" --ops "$demo/modular.json" --check
python -X utf8 $cli --repo . replay "$demo/console.mgcanvas" --ops "$demo/modular-checks.json"
node --test tests/app-package.test.ts tests/module-engine.test.ts tests/runtime-history.test.ts
python -X utf8 $cli --repo . new "$demo/demo.mgcanvas" --ops "$demo/native.json" --check
python -X utf8 $cli --repo . new "$demo/shop.mgcanvas" --ops "$demo/orders.json" --check
python -X utf8 $cli --repo . replay "$demo/demo.mgcanvas" --ops "$demo/flight-checks.json"
python -X utf8 $cli --repo . replay "$demo/demo.mgcanvas" --ops "$demo/flight-replay.json"
python -X utf8 $cli --repo . replay "$demo/shop.mgcanvas" --ops "$demo/orders-replay.json"
node --test tests/board-apps.test.ts tests/runtime-engine.test.ts tests/aurora-demo.test.ts
npm run build
python -X utf8 scripts/aurora-demo/check-apps.py
python -X utf8 scripts/aurora-demo/check-apps.py "$demo/demo.mgcanvas" "$demo/shop.mgcanvas"
python -X utf8 scripts/check-runtime-workbench.py
python -X utf8 scripts/check-ai-browser.py --runtime
```

`flight-checks.json` 核对 10 步，只返回统计。查对象细节时用 `flight-replay.json`。两个请求使用相同步骤。一次实测中，含三个观察对象、去掉观察对象、开启 `checksOnly` 时的 CLI 标准输出依次为 6726、2459、291 字节。该数字包含修订号和换行，随工程标识和环境有变化。字节数只衡量响应体积。

`check-apps.py` 默认使用共享组件版和双店订货，额外验证对照卡复用、步长与标题、独立脚本和共享函数查找。浏览器测试覆盖实际输入、播放、联动、MCP 读数及预演、快照、保存、撤销、重开与调试。输出在 `dist/qa/native-launch/`。纯前端修改重新构建网页即可。旧版单时间轴[工程](../../docs/fixtures/Native-Launch.mgcanvas)保留作兼容回归，用 `python -X utf8 scripts/aurora-demo/check-native.py` 验证。

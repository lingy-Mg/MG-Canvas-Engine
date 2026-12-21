# 画板应用演示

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

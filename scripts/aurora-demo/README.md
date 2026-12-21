# 凌霄一号 · 发射与回收

这是一个独立的展演示例。飞行时刻、分段余量与镜头是虚构的动画关键帧。生成物都写入 `dist/qa/aurora/`。

- 双击 `凌霄一号.html`，点「启动发射」。空格暂停和继续，方向键跳一秒，R 复位，F 全屏。点击阶段名定位片段。分离后可点画中画交换镜头，选「自动」恢复自动跟拍。切换演示情景会复位。
- 在图个明白打开 `凌霄一号.mgcanvas`。右侧循环播放，左侧可在五个片段之间切换。选择后点「切换片段并更新摘要」，在预演里确认，撤销一次可恢复上次画面、表格和标题。每段在独立循环中播放，切换时会接着当前帧显示。
- 工作台脚本没有连续计时器。画板使用脚本调整五个重叠动图的图层顺序，按片段填写摘要。布局审核会报告五个画面间的十对重叠。程序版用浏览器逐帧绘制，支持拖动进度、双机位、切换昼夜、模拟遥测中断和导出 CSV。

## 在仓库根目录生成示例

使用仓库的 Node 依赖与 Python 环境。画板媒体生成与浏览器检查用到 Chrome、Playwright 和支持动画 WebP 的 Pillow。下面的建板命令需要一个尚未使用的输出文件名。完整前端检查需要先运行 `npm run build`。

```powershell
node scripts/aurora-demo/make.mjs
node --test tests/aurora-demo.test.ts
python -X utf8 scripts/aurora-demo/check.py
python -X utf8 scripts/aurora-demo/check.py --media
node scripts/aurora-demo/board.mjs
python -X utf8 skills/mg-canvas-diagrams/examples/mgcanvas.py --repo . new dist/qa/aurora/凌霄一号.mgcanvas --ops dist/qa/aurora/board.json --check
python -X utf8 scripts/aurora-demo/check.py --board
```

HTML 输出已内嵌脚本与样式，可以直接复制到别处离线打开。画板包含独立的动图原件，可单独传递。

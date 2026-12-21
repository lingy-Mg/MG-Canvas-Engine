# 凌霄一号 · 原生画板

打开[示例工程](../../docs/fixtures/Native-Launch.mgcanvas)。车间背景、塔架、两段弹体、尾焰、支腿、降落伞和文字都是工程对象。播放逻辑保存在「启动发射」按钮的脚本中。情景、倍速、循环、播放、复位、时间轴和两条余量显示都用标准画板控件。数值是演示用关键帧。

在仓库根目录运行以下命令。第二条命令的目标文件须为新路径。生成器仅用于首次排版，播放不依赖它。

```powershell
node scripts/aurora-demo/native.mjs
python -X utf8 skills/mg-canvas-diagrams/examples/mgcanvas.py --repo . new dist/qa/native-launch/demo.mgcanvas --ops dist/qa/native-launch/native.json --check
node --test tests/aurora-demo.test.ts
npm run build
python -X utf8 scripts/aurora-demo/check-native.py dist/qa/native-launch/demo.mgcanvas
```

不传文件参数时，浏览器检查读取仓库中的示例工程。检查在本机 Chrome 中运行完整工作台，覆盖拖动、回放、情景、循环、复位、途中导出和新会话重开。截图与导出结果在 `dist/qa/native-launch/`。

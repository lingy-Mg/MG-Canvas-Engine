# Android 手机和平板

需要 Android 9 或更新版本和已更新的 Android System WebView。画板可以离线编辑。手机在 WebView 144 及更新版本上使用边到边画布，顶部状态栏和底部系统导航仍然可见。较早的 WebView 会在系统安全区内显示画布。

- 手机左上角的悬浮入口显示画板名称和保存状态。点「菜单」可查看编辑和导出操作，点「返回画板」或按安卓返回键可回到画布。窄屏可在菜单中查看完整标题和状态。
- 手机底栏优先显示图形、便签、文字、连接和脑图。「添加」中可以找到图片、手写等全部创作工具。画板备注在「菜单 → 备注」。撤销和重做悬浮在底栏右上方。
- 手机画布右上角显示缩放比例，提供缩小、放大和适合窗口。
- 平板窗口宽度超过 720 CSS 像素、且高度超过 500 CSS 像素时，底栏按宽度铺开。默认显示 14 个主工具，包含画板备注。开启「选择」和「平移」后可同时显示 16 个。平板分屏或窗口过窄时使用手机布局。
- 移动端默认收起底栏的「选择」和「平移」。手机在「菜单 → 设置」、平板在「文件 → 设置」可开启「显示选择和平移工具」。使用创作工具时，底栏会显示「选择」，可随时返回选择模式。
- 在默认选择模式下，先点一下对象选中，再拖动已选中的对象。拖动空白处或未选中的对象会平移画布。使用「平移」工具时，从对象上起手也能平移画布。双指可移动画布或捏合缩放。
- 手机和平板都支持外接鼠标和键盘。鼠标可以直接拖动对象，滚轮移动画布，按住 Ctrl 滚轮缩放。点画布后可使用 Ctrl+Z、Ctrl+Shift+Z、Ctrl+C 和 Ctrl+V 等快捷键。
- 在手机菜单点「打开文件…」，从系统文件选择器选择 `.mgcanvas` 工程。应用会自动保存当前画板，重新启动后可继续编辑。
- 在手机菜单的导出区保存独立的 `.mgcanvas` 文件、PNG、整板 Markdown 或易读工程，平板布局可点「保存副本」。下载画板附件也会打开系统文件选择器。
- 在手机菜单的编辑区查看缩放比例、打开图层、粘贴、撤销或重做。选中对象后也可以在此复制或打开对象操作。
- 长按对象后松手，在「图层顺序」中调整叠放位置。也可从「菜单 → 所选对象的操作」打开。独立文字、便签和文档的变换与转换命令也在这里。
- 用「菜单 → 设置」切换外观、设置帧率和拖动吸附。设置页的「返回菜单」和安卓返回键都会先回到菜单。

## 构建与安装

安装 Node.js 24.3 或更新版本、Rust 和 Android Studio。在 SDK Manager 安装 Android SDK 37、Platform-Tools、Build-Tools、Command-line Tools 和 NDK。配置 `JAVA_HOME`、`ANDROID_HOME`、`NDK_HOME`。本项目用支持 Gradle 9 的 JDK 构建。 [Tauri Android 构建环境](https://v2.tauri.app/start/prerequisites/#android)

```sh
npm ci
rustup target add aarch64-linux-android x86_64-linux-android
npm run android:build -- --target aarch64 x86_64 -- --locked
```

构建输出会打印 APK 的位置，通常位于 `src-tauri/gen/android/app/build/outputs/apk/universal/debug/`。生成的调试 APK 可用 `adb install -r <APK 路径>` 安装到已连接的 ARM64 设备或 x86_64 模拟器。需要 32 位设备时可加 `armv7` 构建目标，并先安装 `armv7-linux-androideabi` Rust 目标。

Android 应用版本由 `src-tauri/tauri.android.conf.json` 中的 `version` 指定。

## 验证

运行 `npm run desktop:assets` 和 `npm run check:android`。浏览器检查覆盖小屏手机、手机竖屏和横屏安全区、平板全工具栏、悬浮菜单与全屏菜单页、工具显示偏好、触摸选择和拖动、鼠标和键盘、返回键、双指缩放、系统保存取消、PNG 导出和工程重开。检查使用模拟的原生桥接。

在 Android 模拟器和真机上安装 APK 后，分别检查手机竖屏、平板横屏和旋转。用软键盘输入中文，检查编辑框和操作按钮在键盘打开时仍可用。在系统文件选择器里打开示例板，再导出到 Downloads 并重开，最后退到后台并重新启动，确认本地编辑已恢复。有触控笔的设备可以用不同力度试笔迹。

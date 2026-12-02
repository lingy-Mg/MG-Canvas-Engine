# Android 手机和平板

需要 Android 9 或更新版本和已更新的 Android System WebView。画板可以离线编辑。手机顶部显示画板标题、自动保存状态和设置入口。底部工具栏提供文件、选择、平移、添加、撤销和画布操作。宽屏平板使用横向工具栏。

- 双指移动画布或捏合缩放。使用「平移」工具可单指移动画布，底部工具栏可以创建便签、流程节点、脑图和笔迹。
- 在手机底部点「文件 → 打开文件…」选择其他设备导出的 `.mgcanvas` 工程。应用会自动保存当前画板，重新启动后可继续编辑。
- 在手机底部点「文件 → 导出工程…」，通过系统文件选择器保存独立的 `.mgcanvas` 文件。宽屏平板可点「保存副本」。手机的「其他导出格式」提供整板 Markdown、PNG 和易读工程。下载画板附件也会打开系统文件选择器。
- 点右上角「设置」可切换外观、设置帧率和拖动吸附。点底部「画布」可缩放、回到内容、打开图层、重做和粘贴，选中对象后可以复制或打开对象操作。安卓返回键会先关闭当前面板。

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

运行 `npm run desktop:assets` 和 `npm run check:android`。浏览器检查覆盖手机竖屏与横屏、平板布局、底部面板、返回键路由、双指缩放、系统保存取消、PNG 导出和工程重开。检查使用模拟的原生文件桥接。

在 Android 模拟器和真机上安装 APK 后，分别检查手机竖屏、平板横屏和旋转。用软键盘输入中文，检查编辑框和操作按钮在键盘打开时仍可用。在系统文件选择器里打开示例板，再导出到 Downloads 并重开，最后退到后台并重新启动，确认本地编辑已恢复。有触控笔的设备可以用不同力度试笔迹。

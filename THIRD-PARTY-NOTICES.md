# 第三方软件声明

项目的非商业许可适用于 MG Canvas Engine 的自有内容。各第三方组件由其各自的权利人按上游条款授权。

| 组件 | 上游许可 | 随分发情况 |
| --- | --- | --- |
| [React、React DOM、Scheduler](https://github.com/facebook/react/blob/main/LICENSE) | MIT | 现代浏览器版、Windows 桌面前端及 `docs/fixtures/` 中两个独立 HTML 示例 |
| [Tauri JavaScript API](https://github.com/tauri-apps/tauri/tree/dev/packages/api) | MIT 或 Apache-2.0 | 桌面前端，随本产品按 MIT 分发 |
| [Marked](https://github.com/markedjs/marked) | MIT，附 Markdown 的 BSD-3-Clause 声明 | 本地前端的 Markdown 脑图导入 |
| [zip.js](https://github.com/gildas-lormeau/zip.js) | BSD-3-Clause | 本地前端的 Word 大纲读取 |
| [pdf-lib](https://github.com/Hopding/pdf-lib)、`@pdf-lib/standard-fonts`、`@pdf-lib/upng`、[pako](https://github.com/nodeca/pako)、[tslib](https://github.com/microsoft/tslib) | MIT、zlib 和 0BSD | 本地前端的 PDF 编码 |
| [PptxGenJS](https://github.com/gitbrent/PptxGenJS) 与 [JSZip](https://github.com/Stuk/jszip) | MIT，JSZip 随本产品按 MIT 分发 | 本地前端的 PowerPoint 编码 |
| [Tauri 与其他 Rust crates](https://crates.io/crates/tauri) | 按 crate 分别授权 | 每个 Windows 发行版本附 `THIRD-PARTY-RUST.txt`，其中列有锁定版本、源码和许可文本 |
| [Microsoft Edge WebView2 Runtime 与 SDK](https://developer.microsoft.com/microsoft-edge/webview2/) | Microsoft WebView2 适用条款 | Windows 程序使用 WebView2 加载器；所需 Evergreen 运行时由系统提供，缺失时由安装向导从微软下载 |
| [NSIS 3.13 与 LZMA 解压模块](https://nsis.sourceforge.io/License) | zlib/libpng、CPL-1.0 与 LZMA 链接例外 | Windows 安装器及其卸载程序。[对应源码](https://sourceforge.net/projects/nsis/files/NSIS%203/3.13/) |
| [nsis-tauri-utils 0.5.3](https://github.com/tauri-apps/nsis-tauri-utils/tree/nsis_tauri_utils-v0.5.3) | MIT 或 Apache-2.0 | Windows 安装器插件，随本产品按 MIT 分发 |

`package-lock.json` 和 `src-tauri/Cargo.lock` 记录构建锁定的版本。esbuild 和 Tauri CLI 用于构建，Playwright 和 Chrome 用于验证。`preview/` 的冻结 HTML 和 `docs/fixtures/` 的独立示例仍按原交付形式保存，分发时请一并提供本文件与 `LICENSE`，并保留产物已有的第三方声明。

## React、React DOM 和 Scheduler

MIT License

Copyright (c) Meta Platforms, Inc. and affiliates.

## Tauri JavaScript API

MIT License

Copyright (c) 2017 - Present Tauri Apps Contributors

## nsis-tauri-utils

MIT License

Copyright (c) 2019 - 2022 Tauri Programme within The Commons Conservancy

## Markdown、PDF 和 PowerPoint 的 MIT 组件

- Marked — Copyright (c) 2018+, MarkedJS. Copyright (c) 2011-2018, Christopher Jeffrey.
- pdf-lib — Copyright (c) 2019 Andrew Dillon.
- @pdf-lib/standard-fonts — Copyright (c) 2018 Andrew Dillon.
- @pdf-lib/upng — Copyright (c) 2017 Photopea.
- pako — Copyright (C) 2014-2017 by Vitaly Puzrin and Andrei Tuputcyn.
- PptxGenJS — Copyright (c) 2015-2022 Brent Ely.
- JSZip — Copyright (c) 2009-2016 Stuart Knightley, David Duponchel, Franz Buchinger, António Afonso.

## MIT 条款

上述 MIT 组件适用以下条款。

> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

## BSD-3-Clause

zip.js — Copyright (c) 2023, Gildas Lormeau.

Markdown — Copyright © 2004, John Gruber. All rights reserved.

> Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:
>
> 1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
> 2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
> 3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.
>
> THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

Markdown 的上游条款第 3 项指定名称为 “Markdown”，见 [Marked 附带的 Markdown 许可](https://github.com/markedjs/marked/blob/master/LICENSE)。

## pako 中的 zlib 代码

(C) 1995-2013 Jean-loup Gailly and Mark Adler

(C) 2014-2017 Vitaly Puzrin and Andrey Tupitsin

> This software is provided 'as-is', without any express or implied warranty. In no event will the authors be held liable for any damages arising from the use of this software.
>
> Permission is granted to anyone to use this software for any purpose, including commercial applications, and to alter it and redistribute it freely, subject to the following restrictions:
>
> 1. The origin of this software must not be misrepresented; you must not claim that you wrote the original software. If you use this software in a product, an acknowledgment in the product documentation would be appreciated but is not required.
> 2. Altered source versions must be plainly marked as such, and must not be misrepresented as being the original software.
> 3. This notice may not be removed or altered from any source distribution.

## tslib 0BSD

Copyright (c) Microsoft Corporation.

> Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted.
>
> THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

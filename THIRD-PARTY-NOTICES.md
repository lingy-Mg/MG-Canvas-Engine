# 第三方软件声明

项目的非商业许可适用于 MG Canvas Engine 的自有内容。各第三方组件由其各自的权利人按上游条款授权。

| 组件 | 上游许可 | 随分发情况 |
| --- | --- | --- |
| [悠哉字体](https://github.com/lxgw/yozai-font)、[Ma Shan Zheng](https://github.com/google/fonts/tree/main/ofl/mashanzheng)、[Dancing Script](https://github.com/google/fonts/tree/main/ofl/dancingscript) | [SIL OFL 1.1](assets/handwriting/OFL.txt) | 轻线白板与蓝墨手稿使用的离线字体子集，调整字形和倾斜，分别改名为 MG Fineline、MG Brush 和 MG Script。 |
| [小赖字体](https://github.com/lxgw/kose-font/releases/tag/v3.126)、[Kalam](https://github.com/google/fonts/tree/main/ofl/kalam)、[Caveat Brush](https://github.com/google/fonts/tree/main/ofl/caveatbrush) | [SIL OFL 1.1](assets/handwriting/OFL.txt) | 手绘与荧光手账使用的离线字体子集，分别改名为 MG Notes、MG Draft 和 MG Journal。中文子集调整了字形倾斜和位置。 |
| [React、React DOM、Scheduler](https://github.com/facebook/react/blob/main/LICENSE) | MIT | 现代浏览器版、Windows 桌面前端及 `docs/fixtures/` 中两个独立 HTML 示例 |
| [Tauri JavaScript API](https://github.com/tauri-apps/tauri/tree/dev/packages/api) | MIT 或 Apache-2.0 | 桌面前端，随本产品按 MIT 分发 |
| [@noble/ciphers](https://github.com/paulmillr/noble-ciphers) 和 [@noble/hashes](https://github.com/paulmillr/noble-hashes) | MIT | 网页加入共享时的连接认证与消息加密 |
| [QuickJS](https://bellard.org/quickjs/) 与 [quickjs-emscripten](https://github.com/justjake/quickjs-emscripten) | MIT | 离线 JavaScript 解释器，含单文件 WASM 和绑定 |
| [Sucrase](https://github.com/alangpierce/sucrase)、[Acorn](https://github.com/acornjs/acorn)、lines-and-columns 和 @jridgewell 的映射工具 | MIT | TypeScript 转换、语法分析及模块解析 |
| [ts-interface-checker](https://github.com/gristlabs/ts-interface-checker) | Apache-2.0 | Sucrase 选项校验 |
| [Atomic Editor](https://github.com/kenforthewin/atomic-editor)、[CodeMirror](https://codemirror.net/)、[Lezer](https://lezer.codemirror.net/) 和相关辅助包 | MIT | 按需加载的 Markdown 文档编辑器 |
| [Marked](https://github.com/markedjs/marked) | MIT，附 Markdown 的 BSD-3-Clause 声明 | 本地前端的 Markdown 脑图导入 |
| [MathJax](https://github.com/mathjax/MathJax-src) 和 [MathJax 字体](https://github.com/mathjax/MathJax-fonts) | Apache-2.0 | Markdown 公式的离线排版、New Computer Modern 和 mhchem、bbm、bboldx、dsfont 的 SVG 字形 |
| [mhchemParser](https://github.com/mhchem/mhchemParser) | Apache-2.0 | 化学公式和物理单位解析 |
| [zip.js](https://github.com/gildas-lormeau/zip.js) | BSD-3-Clause | 本地前端的 Word 大纲读取和 Office 文件预览 |
| [PDF.js](https://github.com/mozilla/pdf.js) 和 Adobe CMap | Apache-2.0 和 BSD-3-Clause | 本地 PDF 与 PDF 兼容 AI 文件预览 |
| [ag-psd](https://github.com/Agamnentzar/ag-psd)、[base64-js](https://github.com/beatgammit/base64-js) 和 pako | MIT、zlib | 本地 PSD 合成图预览 |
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

## @noble/ciphers 和 @noble/hashes

MIT License

Copyright (c) 2022 Paul Miller (https://paulmillr.com)

@noble/ciphers 另含 Copyright (c) 2016 Thomas Pornin <pornin@bolet.org>

## nsis-tauri-utils

MIT License

Copyright (c) 2019 - 2022 Tauri Programme within The Commons Conservancy

## Markdown、PDF、PSD 和 PowerPoint 的 MIT 组件

- Atomic Editor — Copyright (c) 2026 Kenny Bergquist.
- CodeMirror — Copyright (C) 2018-2021 by Marijn Haverbeke <marijn@haverbeke.berlin> and others.
- Lezer、style-mod — Copyright (C) 2018 by Marijn Haverbeke <marijn@haverbeke.berlin> and others.
- @lezer/markdown — Copyright (C) 2020 by Marijn Haverbeke <marijn@haverbeke.berlin> and others.
- w3c-keyname — Copyright (C) 2016 by Marijn Haverbeke <marijn@haverbeke.berlin> and others.
- crelt — Copyright (C) 2020 by Marijn Haverbeke <marijn@haverbeke.berlin>.
- @marijn/find-cluster-break — Copyright (C) 2024 by Marijn Haverbeke <marijn@haverbeke.berlin>.
- Marked — Copyright (c) 2018+, MarkedJS. Copyright (c) 2011-2018, Christopher Jeffrey.
- pdf-lib — Copyright (c) 2019 Andrew Dillon.
- @pdf-lib/standard-fonts — Copyright (c) 2018 Andrew Dillon.
- @pdf-lib/upng — Copyright (c) 2017 Photopea.
- pako — Copyright (C) 2014-2017 by Vitaly Puzrin and Andrei Tuputcyn.
- PptxGenJS — Copyright (c) 2015-2022 Brent Ely.
- JSZip — Copyright (c) 2009-2016 Stuart Knightley, David Duponchel, Franz Buchinger, António Afonso.
- ag-psd — Copyright (c) 2016 Agamnentzar.
- base64-js — Copyright (c) 2014 Jameson Little.

## 离线脚本引擎的 MIT 组件

- QuickJS — Copyright (c) 2017-2021 Fabrice Bellard. Copyright (c) 2017-2021 Charlie Gordon.
- quickjs-emscripten — Copyright (c) 2019-2024 Jake Teton-Landis.
- Sucrase — Copyright (c) 2012-2018 various contributors (see AUTHORS).
- Acorn — Copyright (C) 2012-2022 by various contributors (see AUTHORS).
- lines-and-columns — Copyright (c) 2015 Brian Donovan.
- @jridgewell/resolve-uri — Copyright 2019 Justin Ridgewell <jridgewell@google.com>.
- @jridgewell/gen-mapping, @jridgewell/trace-mapping, @jridgewell/sourcemap-codec — Copyright 2024 Justin Ridgewell <justin@ridgewell.name>.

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

Adobe CMap — Copyright 1990-2009 Adobe Systems Incorporated. All rights reserved. 第 3 项中的权利人名称为 Adobe Systems Incorporated。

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

## MathJax、MathJax 字体、mhchemParser、PDF.js 和 ts-interface-checker

Copyright (c) 2017-2026 The MathJax Consortium

mhchemParser — Copyright (c) 2015-2023 Martin Hensel

PDF.js — Copyright 2024 Mozilla Foundation

```text

                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright [yyyy] [name of copyright owner]

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
```

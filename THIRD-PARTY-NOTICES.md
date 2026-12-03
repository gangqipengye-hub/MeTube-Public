# Third-party notices / 第三方声明

## 本仓库的许可范围

MeTube 贡献者有权许可的原创源码采用根目录 [MIT License](LICENSE)，版权声明为 `Copyright (c) 2026 MeTube contributors`。第三方代码、字体、适配内容及其原有声明各自适用相应许可；根目录 MIT 许可不替换它们的条款，也不授予未随本仓库分发的美术、音乐或品牌素材的权利。

本次分发对象是完整 MeTube 应用的源码。源码范围、外部构建依赖和未包含的内容见 [源码分发范围](docs/source-distribution.md)。本声明描述实际保留的材料，不构成对任何私人素材或另行制作的安装包的授权。

## 随源码保留的前端材料

| 材料 | 版本 / 来源 | 适用许可与本地文本 |
| --- | --- | --- |
| React | 19.3.1；[React 官方仓库](https://github.com/facebook/react) | MIT；[react-MIT.txt](src/main/webapp/static/licenses/react-MIT.txt) |
| React DOM | 19.3.1；React 官方仓库 | MIT；[react-dom-MIT.txt](src/main/webapp/static/licenses/react-dom-MIT.txt) |
| Scheduler | 0.28.0；React 官方仓库 | MIT；[scheduler-MIT.txt](src/main/webapp/static/licenses/scheduler-MIT.txt) |
| Three.js | 0.180.0；[r180 上游许可](https://github.com/mrdoob/three.js/blob/r180/LICENSE) | MIT；[three-MIT.txt](src/main/webapp/static/licenses/three-MIT.txt) |
| hls.js | 1.5.17；`src/main/webapp/static/vendor/hls.min.js`；[该版本上游许可](https://github.com/video-dev/hls.js/blob/v1.5.17/LICENSE) | Apache-2.0；[上游版权与许可声明](src/main/webapp/static/licenses/hls-LICENSE.txt) 和 [完整 Apache-2.0 文本](src/main/webapp/static/licenses/Apache-2.0.txt) |
| React Bits 来源与适配内容 | 文件中已有的 React Bits 来源、参考或适配注释；[上游许可](https://github.com/DavidHDev/react-bits/blob/main/LICENSE.md) | MIT + Commons Clause License Condition v1.0；[原许可](ui/third-party/react-bits-LICENSE.md)，[应用内副本](src/main/webapp/static/licenses/react-bits-LICENSE.md) |

React、React DOM 和 Scheduler 的版权声明属于 Meta Platforms, Inc. and affiliates；Three.js 保留 three.js authors 的版权声明。前端构建脚本保留输出中的 legal comments，请在再次构建或分发时保留这些声明及相应的完整许可文本。

hls.js 的上游许可同时列有 Dailymotion 2017 与 Brightcove 2013–2015 的版权信息；这些信息完整保存在 `hls-LICENSE.txt`。本文件及 Apache-2.0 全文应与 vendored 播放器一并保留。后续修改 Apache-2.0 所覆盖的文件时，还应保留上游归属并标明修改。

### React Bits 的范围

上游许可允许将软件作为应用、网站或产品的一部分使用和分发，同时限制组件本身的出售、再许可或再分发，包括组件集合和移植版。本仓库以完整 MeTube 应用提供这些效果，不提供独立组件库或组件模板包。

保留 `src/main/webapp/static/js/`、`src/main/webapp/static/css/` 及其他源文件中现有的来源和适配注释。部分文件注明参考效果概念或采用独立实现；这些说明保留其原意，不将全部文件统一认定为复制品，也不据此删除仍适用的第三方版权或许可。对受第三方权利覆盖的部分，沿用其原许可；MeTube 的 MIT 许可仅覆盖贡献者有权许可的原创部分。

## 字体

本仓库保留以下四个字体族的 WOFF2 文件及 SIL Open Font License 1.1 原文。字体的版权人、保留字体名及具体条款以相应文件为准。

| 字体族 | 本地许可 |
| --- | --- |
| Noto Sans SC | [OFL.txt](src/main/webapp/static/fonts/noto-sans-sc/OFL.txt) |
| Noto Serif SC | [OFL.txt](src/main/webapp/static/fonts/noto-serif-sc/OFL.txt) |
| Titan One | [OFL.txt](src/main/webapp/static/fonts/titan-one/OFL.txt) |
| JetBrains Mono | [OFL.txt](src/main/webapp/static/fonts/jetbrains-mono/OFL.txt) |

字体来源、文件名及校验信息保留在 [font manifest](docs/ui/font-sources/manifest.json)。保留原许可和版权声明，修改字体或再次分发时遵守其中的保留字体名等条件。项目的 MIT 许可不改写字体许可。

## 由使用者自行获取的依赖

Java 的直接依赖与版本见 [pom.xml](pom.xml)，npm 的依赖与锁定版本见 [ui/package-lock.json](ui/package-lock.json)。构建工具和依赖由使用者在本地获取；本源码仓库不携带 Maven JAR、`node_modules`、JDK/JRE、便携 MySQL、WAR、EXE 或安装包。上文列出的已生成前端代码、vendored hls.js 和字体仍属于实际随仓库保留的材料，相关许可已列明。

MySQL Connector/J 8.4.0 的上游条款为 GPLv2、附加权限及 Universal FOSS Exception 1.0，参见 [该版本 LICENSE](https://github.com/mysql/mysql-connector-j/blob/8.4.0/LICENSE) 与 [Oracle 的例外全文](https://oss.oracle.com/licenses/universal-foss-exception/)。它由本地 Maven 构建解析，本仓库不分发其 JAR；不要将其描述为 MIT 依赖。

本地使用的 JDK、MySQL Server、Maven 传递依赖及构建工具仍适用各自上游条款。若另行分发包含这些依赖或运行时的应用包，应按实际包含的文件提供相应许可证、NOTICE 和适用的源代码交付材料；本源码声明不替代那一发行物的核查。

## 本次补充的许可文本来源

- `hls-LICENSE.txt`：来自 hls.js 官方 `v1.5.17` 标签的 `LICENSE`，保留上游版权和声明内容。
- `Apache-2.0.txt`：完整 Apache License 2.0 文本；[Apache Software Foundation 原文](https://www.apache.org/licenses/LICENSE-2.0.html)，[SPDX 标准文本](https://github.com/spdx/license-list-data/blob/main/text/Apache-2.0.txt)。
- `scheduler-MIT.txt`：来自已安装的 `scheduler@0.28.0` npm 包的 `LICENSE`，保留原文件字节。
- React Bits、React、React DOM、Three.js 与四个字体族的现有许可文本均保留。

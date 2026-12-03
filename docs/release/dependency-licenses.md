# Dependency licenses / 依赖许可清单

MeTube 贡献者有权许可的原创源码采用根目录 [MIT License](../../LICENSE)。第三方代码、适配内容、字体和 vendored 文件保留各自许可；MIT 不替换这些条款。具体保留范围见 [第三方声明](../../THIRD-PARTY-NOTICES.md) 和 [源码分发范围](../source-distribution.md)。

本页区分随源码仓库分发的前端材料与由开发者自行获取的构建、Java 和运行时依赖。公开源码的许可范围不等同于另行制作的桌面安装包已经完成许可证、NOTICE 或源代码交付核查。

## Direct Maven declarations (18)

| Group | Artifact | Version | Scope | Expected upstream license |
|---|---|---|---|---|
| org.springframework | spring-webmvc | 6.2.19 | compile | Apache-2.0 |
| org.springframework | spring-jdbc | 6.2.19 | compile | Apache-2.0 |
| org.mybatis | mybatis | 3.5.19 | compile | Apache-2.0 |
| org.mybatis | mybatis-spring | 3.0.5 | compile | Apache-2.0 |
| com.zaxxer | HikariCP | 6.3.0 | compile | Apache-2.0 |
| com.mysql | mysql-connector-j | 8.4.0 | compile | GPL-2.0-only + Universal FOSS Exception 1.0 (review actual JAR) |
| com.fasterxml.jackson.core | jackson-databind | 2.18.6 | compile | Apache-2.0 |
| com.fasterxml.jackson.datatype | jackson-datatype-jsr310 | 2.18.6 | compile | Apache-2.0 |
| org.jsoup | jsoup | 1.18.3 | compile | MIT |
| com.jayway.jsonpath | json-path | 2.9.0 | compile | Apache-2.0 |
| net.minidev | json-smart | 2.5.2 | compile | Apache-2.0 |
| org.slf4j | slf4j-api | 2.0.17 | compile | MIT |
| org.slf4j | slf4j-simple | 2.0.17 | compile | MIT |
| jakarta.servlet | jakarta.servlet-api | 6.0.0 | provided | EPL-2.0 OR GPL-2.0-only with Classpath Exception (confirm artifact) |
| org.apache.tomcat.embed | tomcat-embed-core | 10.1.60 | provided | Apache-2.0 |
| org.apache.tomcat.embed | tomcat-embed-jasper | 10.1.60 | provided | Apache-2.0 |
| org.junit.jupiter | junit-jupiter | 5.12.2 | test | EPL-2.0 |
| org.springframework | spring-test | 6.2.19 | test | Apache-2.0 |

表中的版本与 scope 对应 `pom.xml`，默认 scope 为 compile。许可证列保留各依赖的预期上游许可类型，不把 POM 元数据当作完整许可文本或具体 JAR 的交付证明。Java 依赖由使用者在本地通过 Maven 获取，本源码仓库不分发这些 JAR；制作包含 JAR 的发行包时，需要核对实际解析出的传递依赖及每个随包文件。

## Locked npm packages (40, includes platform-specific optional build packages)

| Package | Resolved version | Declared license | Role |
|---|---|---|---|
| @esbuild/aix-ppc64 | 0.28.2 | MIT | dev/optional |
| @esbuild/android-arm | 0.28.2 | MIT | dev/optional |
| @esbuild/android-arm64 | 0.28.2 | MIT | dev/optional |
| @esbuild/android-x64 | 0.28.2 | MIT | dev/optional |
| @esbuild/darwin-arm64 | 0.28.2 | MIT | dev/optional |
| @esbuild/darwin-x64 | 0.28.2 | MIT | dev/optional |
| @esbuild/freebsd-arm64 | 0.28.2 | MIT | dev/optional |
| @esbuild/freebsd-x64 | 0.28.2 | MIT | dev/optional |
| @esbuild/linux-arm | 0.28.2 | MIT | dev/optional |
| @esbuild/linux-arm64 | 0.28.2 | MIT | dev/optional |
| @esbuild/linux-ia32 | 0.28.2 | MIT | dev/optional |
| @esbuild/linux-loong64 | 0.28.2 | MIT | dev/optional |
| @esbuild/linux-mips64el | 0.28.2 | MIT | dev/optional |
| @esbuild/linux-ppc64 | 0.28.2 | MIT | dev/optional |
| @esbuild/linux-riscv64 | 0.28.2 | MIT | dev/optional |
| @esbuild/linux-s390x | 0.28.2 | MIT | dev/optional |
| @esbuild/linux-x64 | 0.28.2 | MIT | dev/optional |
| @esbuild/netbsd-arm64 | 0.28.2 | MIT | dev/optional |
| @esbuild/netbsd-x64 | 0.28.2 | MIT | dev/optional |
| @esbuild/openbsd-arm64 | 0.28.2 | MIT | dev/optional |
| @esbuild/openbsd-x64 | 0.28.2 | MIT | dev/optional |
| @esbuild/openharmony-arm64 | 0.28.2 | MIT | dev/optional |
| @esbuild/sunos-x64 | 0.28.2 | MIT | dev/optional |
| @esbuild/win32-arm64 | 0.28.2 | MIT | dev/optional |
| @esbuild/win32-ia32 | 0.28.2 | MIT | dev/optional |
| @esbuild/win32-x64 | 0.28.2 | MIT | dev/optional |
| @types/node | 26.6.5 | MIT | dev |
| @types/whatwg-mimetype | 3.0.2 | MIT | dev |
| @types/ws | 8.18.2 | MIT | dev |
| buffer-image-size | 0.6.4 | MIT | dev |
| entities | 7.0.1 | BSD-2-Clause | dev |
| esbuild | 0.28.2 | MIT | dev |
| happy-dom | 21.0.4 | MIT | dev |
| react | 19.3.1 | MIT | runtime |
| react-dom | 19.3.1 | MIT | runtime |
| scheduler | 0.28.0 | MIT | runtime |
| three | 0.180.0 | MIT | runtime |
| undici-types | 8.9.0 | MIT | dev |
| whatwg-mimetype | 3.0.0 | MIT | dev |
| ws | 8.22.0 | MIT | dev |

本表逐项对应 `ui/package-lock.json` 的非根包条目。dev/optional 表示构建期的可选平台包，不表示全部平台二进制会进入应用。React、React DOM、Scheduler 和 Three.js 会进入前端构建产物，因此本源码仓库保留它们的完整许可；构建工具包本身由使用者获取，`node_modules` 不随源码提交。

## Runtime, fonts, vendor files

| Component | Version / material | Treatment in this source distribution |
| --- | --- | --- |
| Noto Sans SC | 101 WOFF2 subsets; SIL OFL 1.1 | 保留原 OFL、字体 manifest 和保留字体名条款。 |
| Noto Serif SC | 101 WOFF2 subsets; SIL OFL 1.1 | 同上。 |
| Titan One | 2 WOFF2 subsets; SIL OFL 1.1 | 同上。 |
| JetBrains Mono | 6 WOFF2 subsets; SIL OFL 1.1 | 同上。 |
| hls.js | 1.5.17 vendored minified JavaScript | 随应用保留；附上游版权声明与完整 Apache-2.0 文本。保留版本来源，修改时标明修改并保留归属。 |
| React Bits 来源与适配内容 | MIT + Commons Clause License Condition v1.0 | 保留原许可与文件内来源注释；按完整应用范围使用和分发，不改授纯 MIT，也不提供独立组件集合。 |
| MySQL Community Server | 开发环境使用 MySQL 8.4；便携构建脚本涉及 8.4.8 | 服务器、便携归档与消息目录二进制不随本源码仓库分发。若另行打包，核对版本、上游校验值、LICENSE/README、组件声明与适用的 GPLv2 对应源码交付义务。 |
| MySQL Connector/J | 8.4.0 | 本地 Maven 依赖，无 JAR 随源码分发。实际再分发时保留 GPLv2、附加权限和 Universal FOSS Exception 1.0，确认例外适用于组合中的相关软件。 |
| JDK / jlink | JDK 17；具体 vendor/update 由使用者选择 | JDK/JRE 不随源码分发。若另行打包运行时，核对供应商、版本、模块 legal 目录及适用的 GPL Classpath Exception 或其他供应商条款。 |

字体的本地文本位于 `src/main/webapp/static/fonts/<family>/OFL.txt`；其他已分发前端材料的完整文本位于 `src/main/webapp/static/licenses/` 及 `ui/third-party/`，路径清单见根目录第三方声明。前端构建保留 legal comments。许可全文和版权声明需要与对应材料一并保留，不能只保留一个上游链接。

## Additional Java dependencies to check when packaging

以下 13 个精确坐标补充直接依赖表，便于检查 Maven 解析结果和未来的二进制包。表格不会声称这些 JAR 已经随源码发布，也不宣称已对每份下载产物完成逐字节或 source/binary 对应验证。若依赖解析结果改变，按实际使用版本更新清单。

| Coordinate | Expected license family | Upstream source / packaging obligation |
| --- | --- | --- |
| net.minidev:accessors-smart:2.5.2 | Apache-2.0 | [json-smart-v2 tag 2.5.2](https://github.com/netplex/json-smart-v2/tree/2.5.2)；保留 LICENSE、版权及适用的 NOTICE。 |
| org.ow2.asm:asm:9.7.1 | BSD-3-Clause | [ASM 许可](https://asm.ow2.io/license.html)、[版本记录](https://asm.ow2.io/versions.html)；保留版权、条件和免责声明，并核对 ASM_9_7_1 的实际文件。 |
| org.eclipse.jdt:ecj:3.33.0 | EPL-2.0 | [Eclipse JDT R4_27](https://github.com/eclipse-jdt/eclipse.jdt.core/tree/R4_27) 是对应发布线的源码入口；核对精确 Maven 产物、about.html、实际许可及源码提供要求，不把带 qualifier 的源码版本直接当作已核实的二进制。 |
| com.zaxxer:HikariCP:6.3.0 | Apache-2.0 | [HikariCP-6.3.0](https://github.com/brettwooldridge/HikariCP/tree/HikariCP-6.3.0)；保留 LICENSE、版权及适用的 NOTICE。 |
| jakarta.servlet:jakarta.servlet-api:6.0.0 | EPL-2.0 OR GPL-2.0-only with Classpath Exception | [6.0.0-RELEASE](https://github.com/jakartaee/servlet/tree/6.0.0-RELEASE)；核对 LICENSE.md、NOTICE.md 和精确 grant，记录适用的许可选择。 |
| com.jayway.jsonpath:json-path:2.9.0 | Apache-2.0 | [json-path-2.9.0](https://github.com/json-path/JsonPath/tree/json-path-2.9.0)；保留 LICENSE、版权及适用的 NOTICE。 |
| net.minidev:json-smart:2.5.2 | Apache-2.0 | [json-smart-v2 tag 2.5.2](https://github.com/netplex/json-smart-v2/tree/2.5.2)；保留 LICENSE、版权及适用的 NOTICE。 |
| com.google.protobuf:protobuf-java:3.25.1 | BSD-3-Clause | [protobuf v25.1](https://github.com/protocolbuffers/protobuf/tree/v25.1)，Java 版本为 3.25.1；保留版权、条件和免责声明。 |
| org.mybatis:mybatis:3.5.19 | Apache-2.0 | 核对精确产物及父 POM；保留 LICENSE、版权及适用的 NOTICE。 |
| org.mybatis:mybatis-spring:3.0.5 | Apache-2.0 | 核对精确产物及父 POM；保留 LICENSE、版权及适用的 NOTICE。 |
| com.fasterxml.jackson.datatype:jackson-datatype-jsr310:2.18.6 | Apache-2.0 | 核对精确产物及父 POM；保留 LICENSE、版权及适用的 NOTICE。 |
| org.slf4j:slf4j-api:2.0.17 | MIT | 核对精确产物及父 POM；保留完整 MIT 文本与版权声明。 |
| org.slf4j:slf4j-simple:2.0.17 | MIT | 核对精确产物及父 POM；保留完整 MIT 文本与版权声明。 |

缺少直接 POM 许可字段时，应查看父 POM 和实际上游文件；不能推断没有许可。JAR 没有内嵌 NOTICE 时，也不能推断不存在应保留的声明。Apache License 2.0 section 4 要求提供许可副本、保留适用归属、对修改作出声明，并在上游包含 NOTICE 时保留其中与分发内容相关的声明。GPL、EPL、BSD 和 MIT 的具体义务仍依实际适用文本处理。

## Dependencies excluded from the current npm manifest

`gsap@3.15.0` 与 `@gsap/react@2.1.2` 已不在当前 `ui/package.json` 或 lockfile 中，当前 40 项 npm 表不把它们当作已分发依赖。若以后重新加入，使用精确版本适用的 GSAP Standard No Charge 条款，而非 MIT。该标准条款允许一般数字界面及商业使用，同时保留对竞争性可视化动画构建工具和删除专有声明等行为的限制；另行提供的企业或定制组件可能采用不同条款。

`@esbuild/win32-x64@0.28.2` 等可选平台二进制属于构建工具。若另行分发这些包，应保留同版本 esbuild 的 MIT 版权/许可并确认实际产物来源，不能把它们自动当作应用运行时材料。

## Source publication and future application packages

1. 源码仓库保留自己的 MIT 许可，以及实际包含的第三方源码、前端产物、播放器和字体的许可与归属。
2. 用户自行安装运行时、解析 Maven/npm 依赖并本地构建。未随源码分发的 JDK、MySQL、JAR 和工具包，不需要先为本次源码仓库完成整套桌面二进制打包审查。
3. 若制作包含这些文件的桌面包，则重新以实际包内容为准检查精确版本、版权、LICENSE/NOTICE、适用的源代码交付与其他条件。源码仓库的许可说明不对未检查的安装包作承诺。
4. 不携带私人图片、音乐、数据库、凭据或旧 Git 历史，不把现有素材的排除等同于取得原素材的许可。

## Primary license references

- [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0.html)
- [MySQL Connector/J 8.4.0 LICENSE](https://github.com/mysql/mysql-connector-j/blob/8.4.0/LICENSE)
- [Universal FOSS Exception 1.0](https://oss.oracle.com/licenses/universal-foss-exception/)
- [React Bits LICENSE](https://github.com/DavidHDev/react-bits/blob/main/LICENSE.md)
- [GSAP Standard License](https://gsap.com/standard-license/)
- [hls.js v1.5.17 LICENSE](https://github.com/video-dev/hls.js/blob/v1.5.17/LICENSE)
- [OpenJDK LICENSE](https://github.com/openjdk/jdk/blob/master/LICENSE)

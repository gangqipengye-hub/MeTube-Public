# MeTube

本地媒体管理应用 · 视频、音乐、播放列表与个人工作区

MeTube 帮你整理自己的媒体文件，保存播放进度、笔记和片段收藏，并在独立的「在线音乐」页面搜索和播放 Audius 上允许公开完整播放的曲目。

这是独立的 **Public source edition / 公开源码版**。默认使用原创几何占位图，不附带第三方主题插画、背景音乐或默认外部片源。应用在本机运行，默认仅监听 `127.0.0.1`。

## 功能

- 视频库：导入、分类、搜索、播放列表、稍后观看与播放进度。
- 播放器：画中画、字幕、时间戳笔记、A–B 片段、跨视频片段收藏。
- 本地音乐：个人收藏、播放历史及本地歌词支持。
- 在线音乐：明确启用后访问 Audius，支持搜索、完整公开曲目播放、队列、切歌与失败重试；没有音频下载或离线缓存功能。
- 个人工作区：媒体目录、番剧计划、个人导出与检查点。
- 界面：浅色/深色主题、键盘操作与减少动画偏好。

在线音乐曲库取决于音源可用性与曲目权限；受限曲目和仅供短试听的结果不会被当成完整播放。在线音乐流和封面不属于本仓库随附的素材。

## Quick start / 本地构建

请先独立安装 JDK 17、Maven 3.9.x、Node.js 22 或更高版本，以及 MySQL 8.4。使用完整 JDK；仅有 JRE 可能无法编译 Java 17 目标。当前仓库提供源码与前端静态代码，没有附带 Windows 安装包。

从项目根目录执行：

```sh
npm --prefix ui ci
npm --prefix ui run build
npm --prefix ui test
mvn --batch-mode --no-transfer-progress test package dependency:copy-dependencies -DincludeScope=test -DoutputDirectory=target/source-runtime-libs
```

构建会在本机解析依赖。`target/`、`node_modules/`、数据库、个人媒体与本地配置均不应提交到仓库。

### 初始化与运行

1. 为 MeTube 准备独立的 MySQL 实例或空数据库，限制为本机访问。
2. 由数据库管理员导入 `database.sql`，再按顺序导入 `database/migrations/001` 至 `016` 的 SQL 文件。
3. 创建专用应用数据库账号，只授予 `media_platform.*` 上的 `SELECT, INSERT, UPDATE, DELETE` 权限；将独立密码保存在本机 `.local/application.properties`。
4. 按 [独立运行指南](docs/release/source-only-build.md) 启动 `cn.yingku.LocalServer`，访问 `http://127.0.0.1:8080/yingku/`。

**No default administrator credential.** 空数据库中的首位注册用户成为管理员；项目不预置通用管理员账号或口令。

这条源码运行路线使用你自行安装的数据库。根目录保留的便携 Windows 工具脚本属于单独的工程路径，所需运行时和主题素材没有随此源码版提供；不要用它们管理已有个人数据库。

## 公开内容检查

```sh
node scripts/check-public-source.cjs --verify
```

`PUBLIC-SOURCE-MANIFEST.json` 记录分发文件路径、规范化字节数与 SHA-256（文本统一按 LF，字体保留原始字节）。该检查验证公开源码范围、必要许可和文件完整性；修改源码并完成审查后，可用 `--write-manifest` 更新清单。它不会把另行制作的安装包或未包含的素材自动批准为可发布。

验证记录见 [本次验收](docs/verification.md)。Java 单元测试、浏览器契约、真实 MySQL 集成和 Windows 实机验收分别记录，不能互相替代。

## 许可

MeTube 贡献者有权许可的原创代码采用 [MIT License](LICENSE)。React Bits 相关内容、字体、播放器及其他第三方材料保留各自许可；根目录 MIT 不覆盖这些第三方权利。

- [第三方声明](THIRD-PARTY-NOTICES.md)
- [源码分发范围](docs/source-distribution.md)
- [依赖清单](docs/release/dependency-licenses.md)
- [贡献指南](CONTRIBUTING.md) · [安全策略](SECURITY.md) · [变更记录](CHANGELOG.md)

原有完整素材、私人开发记录、Git 历史、账号资料与运行时数据均未随本仓库公开。

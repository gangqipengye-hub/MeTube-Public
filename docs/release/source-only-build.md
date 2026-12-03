# 独立源码构建与本机运行

本指南适用于公开源码版。JDK、Node.js、Maven 和 MySQL 由开发者独立安装，仓库不附带便携数据库、JRE 或 Windows 安装包。首次构建需要联网获取锁定依赖。

## 1. 构建与测试

要求完整 **JDK 17**、Maven 3.9.x、Node.js 22+ 和 MySQL 8.4。较新的完整 JDK 也应具备 Java 17 目标支持；精简 JRE 的编译模块可能没有 `ct.sym`，不能据此编译此项目。

在项目根目录执行：

```sh
java -version
javac -version
mvn -version
node --version
npm --prefix ui ci
npm --prefix ui run build
npm --prefix ui test
mvn --batch-mode --no-transfer-progress test package dependency:copy-dependencies -DincludeScope=test -DoutputDirectory=target/source-runtime-libs
```

任何命令失败都应先解决。`test` 范围的依赖复制沿用 LocalServer 的开发类路径，包含嵌入式 Tomcat；目录仅供本地运行，不属于公开源码分发文件。不要把构建成功当成 Windows 安装包或真实数据库迁移已验收。

## 2. 准备独立数据库

使用独立空库验证首次启动。MySQL 服务应仅绑定回环地址，并使用你自己的管理员凭据登录；不要把密码放进命令行参数。

在项目根目录打开 mysql 客户端后，先执行：

```sql
SOURCE database.sql;
SOURCE database/migrations/001_watch_later.sql;
SOURCE database/migrations/002_playlists.sql;
SOURCE database/migrations/003_danmaku_comments_coins.sql;
SOURCE database/migrations/004_cloud_music.sql;
SOURCE database/migrations/005_follow_creators.sql;
SOURCE database/migrations/006_anime.sql;
SOURCE database/migrations/007_anime_defaults_flag.sql;
SOURCE database/migrations/008_registration_guard.sql;
SOURCE database/migrations/009_video_content_sha256.sql;
SOURCE database/migrations/010_video_shared_storage.sql;
SOURCE database/migrations/011_music_collections.sql;
SOURCE database/migrations/012_personal_anime_tracker.sql;
SOURCE database/migrations/013_personal_checkpoints.sql;
SOURCE database/migrations/014_music_recent_playback.sql;
SOURCE database/migrations/015_video_workspace.sql;
SOURCE database/migrations/016_video_clip_collections.sql;
```

确认每条命令成功，不要在出错后继续。由数据库管理员创建 `yingku` 应用账号、设置独立随机密码，只授予 `media_platform.*` 上的 `SELECT, INSERT, UPDATE, DELETE` 权限。应用本身不用管理员权限运行。

对已有数据库升级前，先备份数据库和媒体，在隔离副本验证迁移与恢复。不能把这里的首次初始化步骤直接重复用于未知数据状态。

## 3. 本地配置

建立 `.local/` 目录，在其中创建 `application.properties`：

```properties
db.url=jdbc:mysql://127.0.0.1:3306/media_platform?useUnicode=true&characterEncoding=UTF-8&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false
db.username=yingku
db.password=
media.root=.local/media
```

按实际本机端口修改 `db.url`，并在本地文件填入应用账号密码，或通过 `METUBE_DB_PASSWORD` 环境变量提供。此配置仅用于回环数据库；不要直接拿来连接远程数据库。`.local/` 已被 Git 忽略，不能提交配置或凭据。

## 4. 启动

Windows PowerShell：

```powershell
java "-Dyingku.config=.local/application.properties" -cp "target/classes;target/source-runtime-libs/*" cn.yingku.LocalServer
```

Linux / macOS：

```sh
java -Dyingku.config=.local/application.properties -cp 'target/classes:target/source-runtime-libs/*' cn.yingku.LocalServer
```

访问 <http://127.0.0.1:8080/yingku/>。空数据库中的首位注册用户成为管理员，**没有默认管理员账号或口令**。使用完按 Ctrl+C 正常停止前台 Java 进程，数据库通过其自己的服务工具管理。

需要其他本机端口时可增加 `-Dyingku.port=8081`。不要用保留的便携 `setup/start-db/stop` 脚本管理独立安装的数据库；这些工程脚本针对另一个本地目录布局。

## 5. 源码版默认行为

`metube-clean-template.flag` 固定启用清洁素材配置：旧主题图像请求由应用内原创 SVG 替代，背景音轨被禁用，默认外部片源不导入，也不能通过恢复默认重新加入。在线音乐属于单独页面，需要用户明确启用后才访问 Audius。

下载的音乐流、曲目封面、用户导入的媒体与自行配置的来源均不属于仓库随附材料。其可用性及使用权利由对应来源决定。

## 6. 验证与再次分发

```sh
node scripts/check-public-source.cjs --verify
```

提交行为变化前运行相关 Java/UI 回归，完成审查后更新源码文件清单。实际本轮结果见 [验收记录](../verification.md)。公开源码的许可范围见 [分发范围](../source-distribution.md)、[第三方声明](../../THIRD-PARTY-NOTICES.md) 和 [依赖清单](dependency-licenses.md)。另行制作运行时安装包时，需针对实际包含的依赖和平台完成相应审核。

# Desktop cold backup / 桌面冷备份（开发验证）

This utility is for the desktop app-image built from this revision, not the Maven development database or older launchers. It requires a successful normal shutdown from a launcher implementing the data lock and clean-shutdown marker. Stop any older launcher, database process or external writer first. Do not manually create a clean marker.

本工具只适用于包含新版锁和正常退出标记的桌面安装包，不适用于开发库或旧启动器。先关闭所有旧程序、数据库及外部写入进程，且不要手工创建退出标记。使用本地磁盘上的独立目录，保留充足空间。

From the app-image root in PowerShell (replace both paths with your actual locations; the destination must not already exist):

```powershell
.\runtime\bin\java.exe -cp .\app\yingku.jar cn.yingku.OfflineBackup create "D:\MeTube-data" "E:\MeTube-backup-001"
.\runtime\bin\java.exe -cp .\app\yingku.jar cn.yingku.OfflineBackup verify "E:\MeTube-backup-001"
```

- Copies the stopped MySQL data directory, local media, private desktop state and MySQL client configuration as a single set. It excludes browser profiles, caption/lyric preferences stored in the browser, temporary files and logs. Server-side personal feature tables (011–016), including explicitly saved personal checkpoints, are included as part of the database. Browser-only catalog, watch notes, segment queues, subtitle workbench edits and preferences are not automatically included. Export local personal data separately or explicitly create a database checkpoint before shutdown. A checkpoint covers only supported annotation records, not all browser storage or media; it is sensitive plaintext and is not a general database restore tool. Verify the account and media library identity before restoring.
- Refuses an active lock, missing clean marker, nested/existing destination, or linked/non-regular entries. Verifies SHA-256 and sizes; never deletes originals or overwrites a backup.
- The manifest is an accidental-corruption check, not a signature or protection against a maliciously rewritten manifest.
- The backup contains private account and database credentials, media and user metadata. Store it securely; never upload it to GitHub or attach it to CI.
- Before upgrading, verify the copy. Keep the original intact. The restore command verifies the manifest and copies into a **new directory that does not already exist**. Do not open the backup itself as a live data directory. The launcher now rejects backup manifests. Stop the original application and database before a recovery drill; the restored state retains its database port and credentials. Use the same compatible package with METUBE_DATA_DIR. Do not open an upgraded library in an older program; shared storage and schema changes may be incompatible. No in-place restore or rollback is provided.
- Physical packaged Windows/MySQL shutdown, restore and upgrade drills are required before closing issue 16; fixture tests are not that evidence.

## Isolated restore / 隔离恢复

```powershell
.\runtime\bin\java.exe -cp .\app\yingku.jar cn.yingku.OfflineBackup restore "E:\MeTube-backup-001" "D:\MeTube-recovery-001"
$env:METUBE_DATA_DIR = "D:\MeTube-recovery-001"
.\MeTube.exe
```

Stop the original instance first. Close the restored instance normally and clear the override when done. The restore command never overwrites an existing directory and does not copy the manifest into the live library. A fixture verifies independent bytes and rejection of tampered backups. A real packaged recovery drill is still required.

## Build safety

Never keep the only copy of a library in Maven's disposable target directory. The package script and Maven wrapper now refuse cleanup when known portable data, desktop state, MySQL data or an explicit METUBE_DATA_DIR inside target is detected. The guard is conservative, not a substitute for backups; raw Maven clean bypasses the wrapper. Use a dedicated external data path for desktop development and recovery drills.

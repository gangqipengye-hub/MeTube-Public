# Development setup recovery / 开发环境初始化恢复

The development setup script creates a private pending journal before any database initialization or account changes. It reuses the same randomly generated credentials on retry, writes configuration with atomic same-directory replacement, and marks the installation initialized only after authenticated root verification, base schema and migrations succeed. Normal startup requires configured root authentication and a matching datadir, never a listening port alone. Passwordless probing is restricted to explicitly journaled first-run setup.

- If setup is interrupted, close other setup instances and retry from the same project directory. Keep the entire .local directory intact.
- If a pre-existing datadir/configuration has no journal and no completion marker, setup refuses to guess the credentials or overwrite it. Preserve the database and seek recovery; do not delete .local.
- A partially initialized MySQL datadir that contains files but lacks system tables also requires manual recovery. The script does not erase it.
- Keep .local private: the pending journal and client configuration contain database credentials. Do not commit, upload, or paste them into issue reports.
- Java properties encode non-ASCII media paths with Unicode escapes; the client configuration is UTF-8 without BOM.
- The Windows PowerShell 5.1 and PowerShell 7 fixture verifies state transitions, not a real portable MySQL initialization. A clean Windows installation, interruption/retry with the bundled server and physical package smoke test remain release gates.

## Desktop first-run state

The bundled launcher now records the selected port and generated credentials before MySQL initialization. Existing desktop data must have recognized credentials; an applied library missing system tables or an incomplete non-empty datadir is refused rather than replaced. MySQL readiness and shutdown both verify the authenticated datadir. A previously interrupted legacy initialization without saved credentials requires manual recovery; never delete the original files. The launcher writes its MySQL server configuration in UTF-8, not ASCII. Physical packaged tests are still required for non-ASCII Windows installation paths.

## Private package smoke

The dedicated Windows workflow builds a private clean app-image with the pinned portable tools and linked Java runtime. It calls the actual launcher executable with `--verify-clean-startup` on a new explicit temporary data directory, verifies the empty-library API and ordered MySQL shutdown, then creates and verifies a backup, restores into a separate new directory and starts the restored package. A synthetic file checks media byte preservation; the test does not claim real playback or registered-account migration. No binaries, user data or credentials are uploaded. The mode is a local diagnostic requiring an explicitly isolated empty library, not a normal application launch. Physical desktop/window/GPU and user-data upgrade acceptance remain open.


## Source launcher instance ownership / 源码模式实例归属

The source launchers now write .local/server-instance.json with the exact process creation time, PID and per-launch instance identifier. The identifier is a local coordination marker, not an authentication credential. Reopening checks both the source HTTP response identifier and the recorded process. A generic JSON response or a PID alone is not enough. The new stop script requests normal Tomcat shutdown via the matching private request file, waits for the same recorded process to exit, and only then attempts an authenticated MySQL shutdown for the expected datadir. No Stop-Process or arbitrary PID termination is used.

For a source instance running an older launcher, stop that instance with its original verified procedure before updating, then rebuild without -SkipBuild. If the new scripts refuse an old or ambiguous process record, close the original instance normally or restart Windows normally; preserve the entire .local directory. Do not delete the database, credentials, or lock files, and do not terminate an unidentified process. A legacy PID that now refers to another live process is a conservative refusal requiring local review, not authority to stop it. A source shutdown timeout leaves records for diagnosis and does not force-stop the database. Native Windows tests of these new source-mode checks are still required.

桌面版 MeTube.exe 使用自身的正常退出流程，不能用源码 stop.ps1 代替。源码模式请在同一工作区执行 scripts/stop.ps1；新版首次构建必须包含新的 LocalServer 类。出现旧 PID、其他工作区端口冲突或身份不能确认的提示时，保留数据并先确认原实例正常退出。不要直接删除或重建数据库。

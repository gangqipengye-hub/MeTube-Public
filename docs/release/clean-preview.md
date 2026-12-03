# Clean preview / 干净预览

> 适用范围：本文保留完整桌面运行时与旧候选导出的工程说明。当前公开源码版的许可、运行方法与验收以 [源码分发范围](../source-distribution.md)、[独立运行指南](source-only-build.md) 和 [本次验收](../verification.md) 为准；这里的旧候选状态不表示未包含的素材或安装包已获批准。

Use `Start-MeTube-Clean.cmd` on Windows after installing PowerShell 7, Node.js 22 and JDK 17 (JAVA_HOME). The wrapper prepares/builds the local application when needed and verifies the server reports cleanMode=true. It refuses to silently reuse an ordinary-mode server. Alternatively run `pwsh -File scripts/start-clean.ps1` or set METUBE_CLEAN_MODE=1 before launching a supported server. Stop the old process normally before changing modes.

Clean preview uses original geometric SVG placeholders for bundled theme art and brand/cover images, even if the theme image files are absent; bundled static background audio is blocked and its controls disabled. Local uploaded video/music remains usable. Bundled default anime sources are not seeded or restored. User-supplied existing rules are not deleted or automatically disabled: for a demonstration use a fresh isolated account/library and import only authorized sources. The original theme stays in the private working tree for review.

This is a **runtime preview**, not a clean redistribution package or an approval of any existing artwork, rules, desktop icons, vendor components or runtime licenses. Public packaging remains blocked by the asset/license/history gate. Verify a fully sanitized source export and package separately, including executable icons and all bundled bytes.

Use a new browser profile for a public demo. Clean mode requests a cache-only clear on the entry document and does not automatically request remote discovery results; explicit actions on existing custom rules still require authorization.

## Windows clean app-image template (private candidate)

Run `pwsh -File scripts/package-windows.ps1 -CleanTemplate` after setup on a clean Windows test host. Requires a fresh frontend/Java build and jlink; do not combine with -SkipBuild, -SkipJlink or -PublicRelease. The resulting executable is under `target/desktop-clean/image/MeTube/`. Set an isolated METUBE_DATA_DIR before launching to avoid importing existing private rules or media.

The staged web/rule files are compared byte-for-byte to the private inventory, then unreviewed theme artwork, brand images, audio and bundled rules are removed only from copied staging trees. A marker inside yingku.jar makes CleanPreview permanently enabled for that candidate. The original source tree is unchanged. The placeholder filter returns original geometric images even when the private files are absent. The jar is inspected for the marker and absence of rule JSONs. Icons from the source repository are not passed to jpackage; its generic icon is used.

This does not authorize remaining binaries, JS code, fonts, dependencies or Git history. The public-release gate stays separate. Verify actual app image contents, first start and playback on a clean Windows machine before signing off; arrange upstream license and corresponding-source obligations separately.


## History-free clean source candidate (private only)

From a committed checkout, create a NEW directory outside the repository:

```powershell
$dest = Join-Path $env:TEMP ('metube-source-' + [guid]::NewGuid())
node scripts/export-clean-source.cjs --create $dest
node scripts/export-clean-source.cjs --verify $dest
```

The export reads committed Git blobs, omits original theme art/icons/audio/default
rules, private/course documentation, tracked and untracked user media, local tools/state
and .git, writes an immutable clean-mode resource and SHA-256 file manifest.
Verify **before** building; generated build folders are intentionally rejected by the
pristine-tree verifier. Remaining vendor/player/catalog/font and dependency/license
reviews stay open. Do not publish this candidate. CI separately attempts fresh builds,
explicit clean-profile contracts and private Windows app-image/recovery smoke; full
private-tree suites still run without relaxing their original asset expectations.

## Synthetic demo media (no automatic import)

Install FFmpeg with libx264 and AAC encoders (FFmpeg and ffprobe on PATH).
Generate in a new external directory:
```powershell
node scripts/generate-demo-media.cjs (Join-Path $env:TEMP ('metube-demo-' + [guid]::NewGuid()))
```

This creates a 12-second original test-pattern MP4 with quiet synthetic tone,
8-second WAV, aligned SRT/WebVTT, original LRC, instructions and checksummed manifest.
Use a fresh isolated METUBE_DATA_DIR and browser profile, register a disposable
account, import video and WAV manually, then load subtitle/LRC through existing
controls. Send a synthetic danmaku and test seek, repeat, subtitle delay, lyrics
delay and volume. No automatic service connection, database edit, registration,
import or existing library access. FFmpeg is a demo prerequisite, not bundled runtime.

### Reproducible frontend / synthetic local demonstration

Run `npm --prefix ui ci` and `npm --prefix ui run build` before committing frontend changes. The build updates the tracked generated bundles and content-derived cache suffixes in index.html and the lazy Lanyard loader. Verify with `git diff --exit-code -- src/main/webapp/static` after a clean checkout build. CI refuses uncommitted drift.

For a disposable demonstration, install FFmpeg with libx264 and AAC support and run `node scripts/generate-demo-media.cjs <new external directory>` (outside the repository and media library). It generates 12-second original test-pattern MP4, 8-second WAV tone, SRT/VTT, LRC and a SHA-256 manifest. Nothing is automatically imported. Use a new isolated METUBE_DATA_DIR and a disposable owner account, import the files manually, and exercise playback, seek, danmaku, subtitle offset and lyric delay. The generator and export candidate do not authorize distribution of the app or vendor binaries. No external anime source is needed.

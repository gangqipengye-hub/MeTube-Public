# Publication gates / 发布门禁

> 适用范围：本文保留完整桌面运行时与旧候选导出的工程说明。当前公开源码版的许可、运行方法与验收以 [源码分发范围](../source-distribution.md)、[独立运行指南](source-only-build.md) 和 [本次验收](../verification.md) 为准；这里的旧候选状态不表示未包含的素材或安装包已获批准。

This is a private engineering candidate, not a public release. 这里没有正式下载或再分发授权。

- Review original contributor rights and choose a project license; review restricted components separately.
- Review the exact upstream third-party notices, runtime binaries, asset provenance, and corresponding-source obligations; see [dependency inventory](dependency-licenses.md) and [third-party notices](../../THIRD-PARTY-NOTICES.md).
- Review private Git history and credentials separately. The source archive deliberately omits private history and internal evidence; do not publish the original repository history.
- Verify exact-commit tests, independent source build, Windows app-image cold start, backup/restore, checksum integrity, and real-machine playback/upgrade/graphics behavior.
- Keep authorized synthetic demo media and actual user data separate; [clean preview](clean-preview.md), [quick start](quickstart-and-demo.md), [backup](offline-backup.md).
- A private candidate Artifact is only for authorized review; checksum files are not signatures or license approval. A maintainer must explicitly approve publication after the remaining gates are resolved.

The maintainers keep the internal evidence register in the private development repository. The candidate source intentionally does not include that register.

## Gate ownership and exact-commit evidence

The inventory has 14 pending review IDs plus the root LICENSE requirement. Audit mode prints the IDs; it does not authorize release. The clean candidate omits theme-artwork, theme-icons, brand-images, background-audio and source-rules, but omission does not approve these groups or the original history.

| Gate IDs | Engineering evidence to collect | Final decision |
| --- | --- | --- |
| theme-artwork, theme-icons, brand-images, background-audio, source-rules | Omission and byte inventory, documented original sources or independent replacements | Owner/contributors: rights and permitted distribution |
| vendored-player, mysql-catalog | Exact upstream hashes, version and original license/NOTICE evidence | Owner: redistribution review |
| project-license, missing-root-LICENSE | Contributor list and proposed scope | Owner/contributors: license selection and authorization |
| react-bits, gsap | React Bits adaptation inventory (`docs/ui/react-bits.md`); `gsap` / `@gsap/react` removed from `ui/package.json` & `ui/package-lock.json` (`0` runtime consumers), historical `gsap` gate retained | Owner: permission or replacement for remaining static React Bits adaptations, plus maintainer sign-off on historical GSAP records |
| dependencies, mysql-jdk | Resolved package/JAR/runtime inventory, actual notices and corresponding-source delivery plan | Owner: verify obligations and approve distribution |
| history | Redacted scan and clean history-free export; investigate findings privately | Owner: review history and credentials; never publish private history by default |
| demo-media | Original generator contract and real browser download/import/playback | Owner: approve final screenshots, recordings and accompanying material |

Separate acceptance criteria: exact-commit desktop and extracted-source CI must pass, source and image archives must be independently extracted and tested, checksums must match, and real Windows hardware and a novice first-run usability session must be documented. Do not substitute headless CI for physical GPU, display refresh or minimized-idle measurements. Checksums and source manifests detect inconsistent contents; they are not signatures or proof of provenance if an untrusted party can replace both package and manifest.



## Local private candidate verification (Windows PowerShell 5.1)

The maintainer-only entry point in the private development worktree is `scripts/verify-private-candidate.ps1`. It uses the stock Windows PowerShell 5.1, Node.js 22/npm, Git, JDK 17 (JAVA_HOME), Edge, tar.exe, FFmpeg and ffprobe. Internet access to upstream dependency registries and adequate free disk space are required; this is not an offline bootstrap. Close existing local test/application processes normally before running. The entry point creates its own temporary directory and fresh tools/library; it does not upload archives or use real user media. It is not shipped as an ordinary-user startup command in the clean source archive.

The verifier separately exports and re-extracts the source, builds and runs tests, packages and re-extracts the Windows image, tests disposable-library startup/backup/restore/browser/upgrade, inventories runtime and vendor bytes, and verifies both ZIP hashes against their original values. Successful local checks are recorded separately from hosted CI, hardware and novice usability. A failed run leaves partial private evidence; never distribute its ZIPs. A successful run is still `publicationApproved: false`. All 15 gates remain open pending the required engineering evidence and owner decisions.

For ordinary-user installation, only an authorized private reviewer receives the verified Windows candidate, not the developer worktree, raw history, database or tools. Refer to the quickstart for double-click startup and safe recovery. Do not disclose private candidate files or unredacted logs in a public demonstration.


### Node 22+ and optional isolated dependency cache (Round 15)

The maintainer-only verifier now accepts Node.js 22 or later (including Node 24). For the normal network-enabled run use ` .\scripts\verify-private-candidate.ps1 ` from the private worktree. To reuse trusted existing local tools without reusing a library or previous build output:

```powershell
.\scripts\verify-private-candidate.ps1 -ReuseToolsCache
.\scripts\verify-private-candidate.ps1 -ReuseToolsCache -Offline
```

The first option copies only the worktree's .tools/apache-maven-3.9.11, .tools/repository and .tools/mysql.zip into the isolated extracted source build, verifies copy hashes, and expands the MySQL archive there. No .local, media, target or previous app image is copied. Do not use a cache from an unknown source. Cache copy identity is not upstream signature verification. Offline also requires npm's local cache to contain the locked packages and the HLS package/metadata used for the provenance check; Maven nested calls run offline. Missing dependencies cause failure rather than an online fallback or skipped checks. Offline is a package-manager mode, not a network sandbox. FFmpeg/ffprobe, JDK 17, Git, Node/npm, Edge and stock Windows PowerShell 5.1 are still required. No ZIP, source identity, clean directory or publication checks are relaxed. The new regression for parent POM evidence and plain UTF-8 JSON lines runs before building. Full execution on the owner's PS5.1/Node 24 environment remains pending.


## Round 16 explicit cache and owner review

For a worktree whose .tools is an NTFS junction, provide the trusted physical cache directory with -ToolsCacheDir rather than the junction alias. Use -ToolsCacheDir alone or with -Offline; do not combine it with -ReuseToolsCache. Ancestors and child entries must be non-reparse directories/files; copied cache contents are compared by hash. This does not authenticate upstream downloads. The private worktree contains docs/release/owner-signoff-checklist.md with one decision and evidence requirement for every gate. It is not publication approval and is intentionally not part of the clean source export. The new readable notice collection must pass runtime verification before candidate acceptance.

## R20-F02 private engineering evidence (2026-11-29)

Maintainer-reported local Windows acceptance for exact commit `393d17accd0cdcbf9263deb7eedbd3ebd3d6c804`, based on `6f318b9a75ef43a5b7336a5508d0758749a35344`: UI 1062/1062; Maven 144/144 including 9/9 bounded-body tests; real MySQL 8.4.8 PersonalFeaturesMysqlIT 69 checks; live HTTP fixed/chunked limits and F01 native Edge route-exit persistence; private candidate 9/9 and full package 8/8; 34 staged JARs, 40 npm lock entries, 65 exact notice texts and 8 unresolved embedded-notice findings (maintainer-reported). This is owner-reported evidence for that commit, not hosted Actions evidence or independent legal approval. Keep logs/checksums in the private evidence register. A subsequent docs/CI-only commit changes source/package bytes and needs its own commit-specific output verification.

Use a short real physical session parent (for example `C:\mt`) for Windows candidate runs and a short worktree path; the owner reported a long-path Copy-Item failure before the successful short-path rerun. This is a documented workaround, not a universal long-path fix. Hosted runner admission/billing remains unresolved. Private merge acceptance does not close the 15 publication gates, missing upstream notices, physical refresh/idle measurements or novice first-run acceptance. No release/tag/publication is authorized.

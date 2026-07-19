# STEPWISE QBank Extractor

STEPWISE is a Windows-first Electron desktop application for extracting authorized Android question-bank content into auditable, validated JSONL. It keeps reconnaissance, extraction, validation, review, and staging-only publication separate so an operator can see exactly what happened and why.

## Cross-account handoff

Start a new session with [`PROJECT_CHECKLIST.md`](PROJECT_CHECKLIST.md), then read [`progress/CURRENT_STATUS.md`](progress/CURRENT_STATUS.md) and [`progress/VERIFICATION_LOG.md`](progress/VERIFICATION_LOG.md). Those files describe the complete build scope, checked and unchecked work, exact environment constraints, verification commands, artifact details, external blockers, and how to resume. Keep them updated after every substantial change.

## Authorization and safety

Use this application only for Android applications and content that you are contractually authorized to inspect, automate, and migrate. STEPWISE does not bypass authentication, defeat TLS pinning, root devices, patch APKs, circumvent subscriptions, guess unavailable content, call third-party AI services, or write directly to production imports. Live actions are intentionally adapter-bound and disabled when the normal authorized route is unavailable.

## Development setup

Requirements: Windows 10/11, Node.js 22 LTS, Corepack, and pnpm 11. The mock workflow does not require Android SDK, an APK, an emulator, Appium, Java, or JADX.

```powershell
corepack enable
corepack pnpm install
corepack pnpm check
corepack pnpm dev
```

`pnpm-workspace.yaml` uses pnpm 11's `allowBuilds` policy to permit only the Electron, electron-builder, and esbuild build scripts. No global system dependency is installed automatically.

## Mock mode

Create a Mock project from Projects, then follow the Gate Rail:

1. Run Environment Diagnostics.
2. Run Reconnaissance and inspect the saved hierarchy, HTML, and network fixtures.
3. Approve the highest available extraction method (local → API → WebView → native → OCR).
4. Save selectors, run the 15-stage one-question capture, compare evidence, and approve it.
5. Run the exactly-50-record pilot. The fixture contains valid, warning, and failure/review cases and enforces the acceptance gate.
6. Start, pause, resume, stop, and retry the checkpointed bulk run.
7. Review warning records, preserve provenance, and export validated output and the optional fixture staging package.

Mock data is visually marked throughout the UI and is never presented as live extracted output.

## Live mode

Live projects require an authorized app and normal signed-in operator session. Select an installed package or APK only after confirmation. The live adapters use ADB, Appium/WebdriverIO, the normal WebView/native contexts, optional network observation, and reconnaissance-only JADX integration. OCR is disabled by default and cannot silently become a full-record method. Missing tools are reported as diagnostics rather than installed automatically.

## Commands

```powershell
corepack pnpm dev             # Electron development shell
corepack pnpm build           # Electron main/preload/renderer build
corepack pnpm package:win     # Windows unpacked directory package
corepack pnpm test            # Vitest unit/integration suite
corepack pnpm test:ui         # Playwright renderer workflow test
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm format:check
```

The Windows package currently targets an unpacked `release/win-unpacked` directory for smoke testing. A signed installer, application icon set, and live-device verification require the operator's signing identity and authorized Android environment.

## Troubleshooting

- If diagnostics report missing Android tools, configure `ANDROID_SDK_ROOT` and ensure `adb` is on PATH; do not bypass the diagnostic gate.
- If an emulator is offline, use the controlled restart action and wait for `sys.boot_completed`; never root or patch the image.
- If Appium or UiAutomator2 ports collide, use the per-worker port fields shown in diagnostics and stop abandoned sessions.
- If output recovery reports a torn JSONL line, STEPWISE preserves complete lines and records the discarded tail in the log.
- If a pilot is locked, fix the reported validation/gate reason or record an explicit, timestamped operator override with a documented reason.

See [ARCHITECTURE.md](ARCHITECTURE.md), [SECURITY.md](SECURITY.md), and [USER_GUIDE.md](USER_GUIDE.md) for implementation and operating detail.

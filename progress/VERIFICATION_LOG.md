# Verification log

Use append-only dated entries for material verification. Update the current baseline in `CURRENT_STATUS.md` after each run.

## 2026-07-19 — Core suite

- `corepack pnpm format`: pass.
- `corepack pnpm check`: pass (Prettier check, ESLint, strict TypeScript, Vitest).
- Vitest result: 10 test files, 39 tests passed.
- Secret-redaction, Windows path, SQLite persistence, torn JSONL, duplicate/hash, scroll-completion, ADB argument, network-redaction, pilot, and export tests included.

## 2026-07-19 — Renderer workflow

- `corepack pnpm test:ui`: pass.
- Playwright result: 1 test passed.
- Covered: create mock project → mock AVD start → Appium session create → diagnostics → reconnaissance → approve API method → selectors → one-question capture/approval → 50-question pilot → bulk start/pause/resume → review → staging export.

## 2026-07-19 — Build and Windows package

- `corepack pnpm build`: pass.
- `corepack pnpm package:win`: pass before latest placeholder-icon generator change.
- Output: `release/win-unpacked/STEPWISE QBank Extractor.exe` (approximately 225 MB) and `resources/app.asar`.
- Runtime dependencies are bundled; staged app has no production `node_modules` dependency tree.
- Electron Builder pnpm collector incompatibility was avoided with a generated dependency-free packaging app and npm-compatible child environment.

## 2026-07-19 — Launch smoke

- Inherited `ELECTRON_RUN_AS_NODE=1` initially forced Electron into Node mode; this was diagnosed, not an application defect.
- With that environment variable removed, the packaged executable remained alive after eight seconds.
- The exact smoke-test process was terminated afterward; no STEPWISE/Electron process remained.

## 2026-07-19 — Final icon and artifact re-verification

- `corepack pnpm format`: pass after adding the explicit `node:buffer` import required by ESLint.
- `corepack pnpm check`: pass; 10 Vitest files and all 39 tests passed.
- `corepack pnpm test:ui`: pass; the complete mock Gate Rail workflow passed in 11.0 seconds.
- `corepack pnpm package:win`: pass; main, preload, and renderer production bundles built and the unpacked Windows app was emitted.
- Electron Builder accepted the generated icon and did not report its default-icon fallback.
- The icon was extracted from `STEPWISE QBank Extractor.exe` at 32×32 and visually inspected as the intended navy/teal/white STEPWISE mark.
- Executable SHA-256: `CA32C60FE9FB9404A829A18A2712358FB742381B542F49FEC1C5D2713D26EFCA`.
- With `ELECTRON_RUN_AS_NODE` removed, the final packaged executable remained alive after eight seconds; smoke PID `15016` was terminated afterward.

## Pending external verification

- Live ADB/Appium/emulator/JADX behavior requires an operator-authorized application, account/session, and target device.
- Installer signing requires the operator's real signing identity.

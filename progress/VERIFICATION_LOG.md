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

## Pending verification

- Re-run all checks, Windows packaging, icon warning inspection, and launch smoke after the placeholder-icon generator change.

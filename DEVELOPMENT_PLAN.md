# Development plan

## Completed

- Initialized a pnpm monorepo with Electron, React, Vite, Vitest, Playwright, ESLint, and Prettier.
- Implemented the secure main/preload/renderer boundary and typed IPC.
- Implemented schemas, SQLite project store, audit trail, atomic evidence, process runner, redaction, diagnostics, ADB/emulator/Appium/JADX/network adapters, extraction state machine, validation, checkpointing, media/reporting/export, and mock orchestration.
- Implemented the complete mock Gate Rail in the renderer: project → diagnostics → reconnaissance → method → selectors → one-question → pilot → bulk → review → export.
- Added 39 unit/integration tests covering schema, hashing/validation, screen/method/pilot gates, scroll deduplication, process redaction, ADB argument safety, checkpoint recovery, project persistence, network redaction, and export artifacts.
- Added OS-backed safe storage boundary, security documentation, and repository guardrails.
- Added durable cross-account handoff documentation: a complete project checklist plus current-status and verification progress files.
- Built and launch-smoke-tested the unpacked Windows artifact; mock AVD/Appium controls now use typed IPC actions.

## Remaining / environment-bound

- Verify live ADB/Appium/emulator/JADX adapters against an operator-authorized application.
- Produce signed installer artifacts after the operator supplies a signing identity; the current generated placeholder icon is embedded and verified.
- Add a production staging connector only after its target contract and authorization are supplied; the current adapter is intentionally fixture-only.

## Known limitations

The live adapters deliberately report unavailable when tooling, device, or authorized source evidence is absent. Mock data is synthetic and cannot validate a particular vendor app's selectors. Windows installer signing and live-device evidence cannot be completed from this repository alone.

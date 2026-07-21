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
- Implemented the first-class offline local-package route: signature scanning, metadata-only SQLite probing, explicit editable mapping approval, inline and relational option/explanation/media mappings, one-question approval, exactly-50 pilot, checkpointed pause/resume/stop export, and review-queue integration.
- Added a complete button-only Local Package UI, persisted mapping/approval state, Android-stage bypass screens, recovery CLI defaults, read-only/mutation tests, torn-stream recovery, and a second Playwright end-to-end workflow.
- Created and smoke-tested an assisted NSIS installer signed with the non-exportable self-signed `STEPWISE Development` certificate; the public certificate is emitted separately for explicit trust on test machines.
- Corrected the installed main-process dependency bundle, added a packaging-time unresolved-import guard, and replaced the process-liveness smoke with an installed-window/error-detection regression test.
- Corrected the sandboxed preload to bundled CommonJS, added real Electron bridge/folder/restart verification, tolerated unavailable optional SQLite virtual-table modules, and implemented the explicitly approved legacy iMD `Questions`/`Answers` mapping.
- Completed the authorized real iMD metadata probe, one-question verification, and exactly-50 pilot; the pilot passed and bulk export was not run.

## Remaining / environment-bound

- Verify live ADB/Appium/emulator/JADX adapters against an operator-authorized application.
- Replace the development self-signed certificate with a publicly trusted CA-issued identity before external distribution.
- Add a production staging connector only after its target contract and authorization are supplied; the current adapter is intentionally fixture-only.
- Run the metadata-only probe against the copied iMD package and obtain operator approval of the detected mapping before any real pilot or bulk export.

## Known limitations

The local implementation is verified against synthetic SQLite/package fixtures; it has not sampled or exported the real iMD content. The real database shape still requires metadata-only probe review and explicit operator mapping approval. The development installer is cryptographically self-signed but remains untrusted until its public certificate is explicitly installed; a publicly trusted release identity and live-device evidence cannot be completed from this repository alone.

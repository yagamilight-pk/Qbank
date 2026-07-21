# Current status

Last updated: 2026-07-21 (Asia/Karachi)

## Current phase

The standalone offline Local Package implementation is complete, tested, packaged, and launch-smoke verified. The copied iMD source has not been content-sampled, piloted, or bulk-exported. Real extraction remains intentionally stopped before the metadata-only probe and operator mapping approval.

## Just completed

- Added signature-based local package scanning and metadata-only SQLite schema/count/key/index reporting.
- Enforced read-only SQLite plus `PRAGMA query_only = ON`; tests prove a source mutation is rejected.
- Added explicit editable inline/relational mapping approval with ambiguity justification and schema validation.
- Persisted approved mapping, one-question approval, pilot results, and local workflow state in the project store for reuse after restart.
- Added local normalization for inline/row options, correct answers, explanations, taxonomy, and one-to-many media.
- Added one-question and exactly-50 gates, append-safe/checkpointed export, media checksum verification, torn-tail recovery, middle-corruption refusal, deduplication, and pause/stop/resume controls.
- Completed the button-only Local Package UI and marked Android-only pages **Not required for Local Package**.
- Added positional/default recovery CLI commands without making PowerShell part of the normal workflow.
- Removed 16,615 accidentally tracked pnpm-cache files from Git while preserving the local cache.
- Added a second Playwright workflow for the Local Package route and repaired Windows test-server teardown.
- Built a fresh assisted NSIS installer and unpacked application signed with the non-exportable self-signed `STEPWISE Development` certificate.
- Fixed the installed-app `ERR_MODULE_NOT_FOUND` startup defect by bundling `zod`, `@stepwise/extraction-local`, and `@stepwise/reporting` into the main process.
- Added a packaging guard that rejects non-Electron/non-Node runtime imports and a reusable installed-app smoke that requires the real STEPWISE window while rejecting startup error dialogs/output.
- Verified installer/application signer thumbprints, exported only the public certificate, and passed silent install → real application window → silent uninstall cleanup.

## Active task

No real extraction is running. The next in-scope step is a metadata-only probe of `D:\Qbank\local-input\imd-files`, followed by human review and approval of the detected mapping. Do not run a real pilot or bulk export before that approval.

## Standalone runtime status

- Codex/OpenAI: not required at runtime; no OpenAI or AI client exists in the local route.
- Network: the Local Package route makes no network requests. The repository's localhost Appium client belongs only to the separate Android route.
- Operator path: folder selection through completed export controls is available in the desktop UI; CLI is test/recovery only.
- Source access: SQLite read-only/query-only; output is containment-checked outside the source.
- Android stack: Android, ADB, Appium, emulator, WebView, network observation, and OCR are bypassed for a selected complete local package.
- Persistence: approved mapping and gates are saved in the project SQLite workflow state and reloaded on startup.
- Gates: bulk start is rejected unless the one-question comparison and exactly-50 pilot have passed.

## Resume commands

```powershell
corepack pnpm check
corepack pnpm test:ui
corepack pnpm package:win
```

Do not run `local:pilot`, `local:export`, or the real UI bulk action until the operator approves the metadata-derived mapping.

## Current verification baseline

- Formatting, ESLint, and strict TypeScript: pass.
- Vitest: 11 files, 46 tests passed.
- Playwright: 2 complete UI workflows passed (original mock Gate Rail plus Local Package).
- Electron/Vite production build, Windows NSIS installer, and unpacked packaging: pass.
- Signed installer smoke: install exit 0; expected STEPWISE window appeared after 12 seconds; no error dialog or startup exception; uninstall exit 0; temporary installation removed.
- Installer: `D:\Qbank\release\STEPWISE-QBank-Extractor-Setup-0.1.0-x64.exe`.
- Installer size: 99,941,552 bytes.
- Installer SHA-256: `4FB83228A1B98177591F5A85FF58B8E55C793EC641D256CBFD0AA6BA05363D94`.
- Executable: `D:\Qbank\release\win-unpacked\STEPWISE QBank Extractor.exe`.
- Executable size: 225,723,000 bytes.
- Executable SHA-256: `98C44F5C277195A582F69580C5FC8172141E38A41AB140E6E675C7DF04AEFB34`.
- Signature: `CN=STEPWISE Development`, thumbprint `98DFB2ADDD37A8C0F23CF3E802E7DB58535973FF`, no timestamp.
- Public certificate: `D:\Qbank\release\STEPWISE-Development-Code-Signing.cer`; private key remains non-exportable in `Cert:\CurrentUser\My`.

## Remaining decisions and external blockers

- Operator must review and approve the mapping produced by the real metadata-only probe. This is the only decision needed before the one-question test.
- A CA-issued code-signing identity is still required for a publicly trusted external release. The current development installer is signed but reports an untrusted root until its public certificate is explicitly trusted on the target machine.
- Live Android adapter verification remains optional and separately requires an authorized APK/account/device; it is not required for the complete local package route.
- A production import contract remains absent by design.

## Environment notes

- Workspace: `D:\Qbank`; shell: PowerShell; target: Windows x64.
- Use `corepack pnpm`; remove inherited `ELECTRON_RUN_AS_NODE` for Electron smoke launches.
- `local-input`, `local-output`, source databases, extracted content, media, captures, logs, and credentials remain Git-ignored.

## Resume instructions

Read `PROJECT_CHECKLIST.md`, this file, `progress/VERIFICATION_LOG.md`, `AGENTS.md`, `ARCHITECTURE.md`, and `SECURITY.md`. Preserve the source read-only boundary. The immediate next action, only after operator direction, is metadata-only probe; stop again for mapping approval before reading question records.

# Current status

Last updated: 2026-07-21 (Asia/Karachi)

## Current phase

The standalone offline Local Package implementation is complete, audited, tested, packaged, and installed-launch verified. The authorized copied iMD source passed its metadata probe, one-question verification, and exactly-50 pilot. Bulk export was not run.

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
- Corrected the sandboxed Electron preload format and removed the installed app's silent browser-mock fallback; the real secure bridge, folder selection, and restart persistence now have a dedicated Electron smoke.
- Preserved usable database metadata when optional `spellfix1` virtual tables cannot be loaded and added deterministic legacy `Questions`/`Answers` mapping with explicit inferred-join approval.
- Probed `D:\Qbank\local-input\imd-files`, approved the single supported mapping after aggregate join validation, passed one valid question and the exactly-50 pilot, and confirmed the 65-file source manifest remained unchanged.

## Active task

No extraction is running. The real pilot passed, but bulk export remains stopped. The installed UI still requires its own project-local mapping approval and one-question approval before bulk can unlock; those approvals persist after the operator performs them in that project.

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
corepack pnpm test:electron
corepack pnpm package:win
corepack pnpm test:installer
```

Do not run `local:export` or the real UI bulk action unless the operator intentionally starts bulk after reviewing the passed pilot.

## Current verification baseline

- Formatting, ESLint, and strict TypeScript: pass.
- Vitest: 11 files, 48 tests passed.
- Playwright: 2 complete UI workflows passed (original mock Gate Rail plus Local Package).
- Real Electron smoke: secure bridge, 24 typed methods, folder selection, persisted local state, and full restart passed.
- Electron/Vite production build, Windows NSIS installer, and unpacked packaging: pass.
- Signed installer smoke: install exit 0; expected STEPWISE window appeared after 12 seconds; no error dialog or startup exception; uninstall exit 0; temporary installation removed.
- Installer: `D:\Qbank\release\STEPWISE-QBank-Extractor-Setup-0.1.0-x64.exe`.
- Installer size: 99,942,128 bytes.
- Installer SHA-256: `094347A04D829F02A1A5AA03C46FE0A2DB7231D6FB6F098A608C58017FC320CE`.
- Executable: `D:\Qbank\release\win-unpacked\STEPWISE QBank Extractor.exe`.
- Executable size: 225,723,000 bytes.
- Executable SHA-256: `98C44F5C277195A582F69580C5FC8172141E38A41AB140E6E675C7DF04AEFB34`.
- Signature: `CN=STEPWISE Development`, thumbprint `98DFB2ADDD37A8C0F23CF3E802E7DB58535973FF`, no timestamp.
- Public certificate: `D:\Qbank\release\STEPWISE-Development-Code-Signing.cer`; private key remains non-exportable in `Cert:\CurrentUser\My`.

## Remaining decisions and external blockers

- No additional implementation decision is required for local extraction. In each new installed-app project, the operator must still confirm the displayed mapping and one-question comparison before the persisted gates unlock.
- A CA-issued code-signing identity is still required for a publicly trusted external release. The current development installer is signed but reports an untrusted root until its public certificate is explicitly trusted on the target machine.
- Live Android adapter verification remains optional and separately requires an authorized APK/account/device; it is not required for the complete local package route.
- A production import contract remains absent by design.

## Environment notes

- Workspace: `D:\Qbank`; shell: PowerShell; target: Windows x64.
- Use `corepack pnpm`; remove inherited `ELECTRON_RUN_AS_NODE` for Electron smoke launches.
- `local-input`, `local-output`, source databases, extracted content, media, captures, logs, and credentials remain Git-ignored.

## Resume instructions

Read `PROJECT_CHECKLIST.md`, this file, `progress/VERIFICATION_LOG.md`, `AGENTS.md`, `ARCHITECTURE.md`, and `SECURITY.md`. Preserve the source read-only boundary. The next content action is bulk export only when the operator deliberately starts it; the verified pilot artifacts remain under ignored `local-output`.

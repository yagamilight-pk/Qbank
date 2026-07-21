# STEPWISE QBank Extractor — Build Specification and Complete Checklist

This is the durable product/build handoff for STEPWISE QBank Extractor. It complements the authoritative manual workflow in `Stepwise_Android_QBank_Extraction_Guide.docx` and the implementation request in `instrucitons.md`. Future agents must read this file, `progress/CURRENT_STATUS.md`, `progress/VERIFICATION_LOG.md`, `ARCHITECTURE.md`, and `SECURITY.md` before editing.

## What we are building

A production-quality Windows Electron desktop application that converts an operator-authorized copied local package or Android question-bank workflow into a safe, auditable pipeline. A complete local package is the preferred standalone route and bypasses Android, network, and OCR stages.

The extraction priority is fixed: accessible local package/database → authenticated structured API → WebView DOM → native Appium hierarchy → OCR fallback. OCR is disabled by default and always review-bound. The application never bypasses authentication, TLS pinning, subscriptions, licensing, or device security; never roots or patches APKs; never reconstructs unavailable content; never sends content to third-party AI; and never writes directly to production.

## Target stack and repository

- Windows 10/11 desktop; Node.js 22 LTS target (the current workstation reports Node 24.18.0).
- pnpm 11 monorepo via Corepack, TypeScript, Electron, React, Vite/electron-vite.
- Zod schemas, built-in `node:sqlite`, Pino, WebdriverIO/Appium, Vitest, Playwright, ESLint, Prettier.
- Application: `apps/desktop`; reusable implementation packages: `packages/*`; end-to-end test: `tests/ui`.
- Unpacked Windows artifact: `release/win-unpacked/STEPWISE QBank Extractor.exe`.
- Assisted installer: `release/STEPWISE-QBank-Extractor-Setup-0.1.0-x64.exe`.

## Complete project checklist

### 0. Repository and governance

- [x] Read the complete DOCX reference and implementation instructions.
- [x] Initialize pnpm workspace, root scripts, TypeScript project, linting, formatting, test configs, and lockfile.
- [x] Add strict Git ignores for credentials, sessions, APKs, captures, extracted output, SQLite, logs, HAR, decompiled files, build output, and reports.
- [x] Add `AGENTS.md`, README, architecture, security, user guide, decisions, development plan, this master checklist, and progress handoff files.
- [x] Record legal authorization and prohibited-capability boundaries in UI and docs.

### 1. Secure Electron foundation

- [x] Main/preload/renderer split with typed `StepwiseApi`.
- [x] Disable renderer Node integration; enable context isolation, sandbox, and web security.
- [x] Validate every IPC payload with Zod; expose no arbitrary command/path/eval API.
- [x] Deny permissions, child windows, and navigation; allow only explicit HTTPS external links.
- [x] Keep SQLite, filesystem, processes, Android tooling, and secrets in the main process.
- [x] Add OS-backed Electron `safeStorage` secret store with no plaintext fallback and an in-memory test store.

### 2. Data, persistence, and audit

- [x] Implement normalized question schema v1 and migration boundary.
- [x] Implement project/diagnostic/selector/pilot/bulk/log/runtime input schemas.
- [x] Implement SQLite projects, workflow state, selector profiles, corrections, and audit events.
- [x] Use transactions for important metadata changes.
- [x] Enforce project workspace path containment and atomic evidence writes.
- [x] Recover append-safe JSONL and discard only an incomplete final line.

### 3. Process and environment infrastructure

- [x] Process runner uses executable/argument arrays, `shell: false` for runtime commands, PID/lifecycle tracking, timeouts, cancellation, truncation, persistence, and cleanup.
- [x] Redact authorization, bearer, cookies, JWTs, passwords, tokens, query secrets, and configured patterns.
- [x] Detect OS/Node/pnpm/Java/SDK/ADB/emulator/AVDs/devices/Appium/UiAutomator2/JADX/mitmproxy/disk/memory/permissions/ports/SQLite.
- [x] Missing live tools produce remediation diagnostics rather than automatic global installs.

### 4. Android and reconnaissance adapters

- [x] ADB: devices, server restart, confirmed install, package search, activity resolution, launch/stop/restart, screenshot, hierarchy, package-scoped pull, run-as, boot state.
- [x] Emulator: list AVDs, managed start/stop, optional confirmed wipe, exponential boot wait.
- [x] Appium: managed server/port/logs, UiAutomator2 session, contexts, source, screenshots, WebView capture, abandoned-session recovery.
- [x] JADX: read-only decompile/search/GUI boundaries with explicit confirmation and no APK modification.
- [x] Network observation: redacted fixture import, candidate field/endpoint discovery, optional confirmed mitmweb boundary without pinning bypass.
- [x] Separate local/API/WebView/native/OCR extraction adapters and typed recoverable results.
- [x] Mock AVD, ADB, application, and Appium UI controls cross the typed IPC boundary and log results.
- [ ] Verify live adapters against an operator-authorized APK/session/device. **External authorization/environment required.**

### 5. Extraction and validation

- [x] Enforce extraction priority and explicit operator method approval.
- [x] Implement ordered 15-stage one-question state machine and evidence paths.
- [x] Rank selectors resource ID → accessibility → semantic → text → XPath → coordinates.
- [x] Detect/merge scroll segments, remove overlap, retain evidence, and require explicit end confirmation.
- [x] Normalize Unicode/HTML/plain text and compute canonical SHA-256 content hashes.
- [x] Deterministically validate IDs, stems, options, correct-answer count, explanation/media status, screen state, HTML, OCR, encoding, method changes, duplicate IDs/content/stems, missing final option, and option-count anomalies.
- [x] Attach stable error/warning code, severity, field path, message, resolution, and evidence reference.

### 5A. Standalone local-package route

- [x] Select the copied source folder through the desktop UI and mark Android stages not required.
- [x] Detect SQLite, archive, manifest/checksum, unsupported-store, and extensionless media signatures without modifying the source.
- [x] Open SQLite with read-only and query-only enforcement; test that mutations fail.
- [x] Emit metadata/schema/count/key/index reports without logging question content.
- [x] Propose inline and related-table mappings while requiring explicit editable operator approval and ambiguity justification.
- [x] Preserve usable metadata when optional SQLite virtual-table modules are unavailable and infer an explicitly approved legacy `Questions`/`Answers` join when no foreign key is declared.
- [x] Persist the approved mapping and one-question approval in project workflow state for restart reuse.
- [x] Normalize inline/row options, correct answers, explanations, taxonomy, and one-to-many media.
- [x] Enforce one-question approval and an exactly-50 local pilot before bulk unlock.
- [x] Support start/pause/stop/resume with per-record checkpoints, append-safe recovery, deduplication, and verified media copies.
- [x] Expose the full normal workflow through typed UI buttons; retain CLI only for test/recovery.
- [x] Keep the local route independent of Codex/OpenAI, AI APIs, network requests, Android, ADB, Appium, emulator, and OCR.

### 6. Pilot, bulk, failure, and media

- [x] Synthetic one-question capture writes evidence and append-safe accepted JSONL after approval.
- [x] Exactly-50-question diverse pilot calculates completeness, validity/review/failure, latency, retries, crashes, session expiry, unexpected screens, and gate reasons.
- [x] Gate requires ≥48 complete, reliable answer detection, understood failures/retry paths, no silent truncation, resume/dedupe/media/hash verification.
- [x] Explicit timestamped/audited operator override with a substantive reason.
- [x] Bulk start/pause/resume/stop/retry, stable partition ownership, one conservative worker, checkpoint per accepted record, resume without duplicate IDs.
- [x] Bounded retry/backoff helpers, failure evidence bundle, estimated progress, graceful shutdown, and media checksum/atomic queue support.

### 7. Review and export

- [x] Review queue shows source record, provenance, warnings/errors, evidence references, method/fallback context, operator notes, and approve/reject/retry actions.
- [x] Review decisions are auditable and original provenance is preserved.
- [x] Export questions/review/failures JSONL, media folder, validation JSON/HTML, summary, provenance, and audit JSONL.
- [x] Optional fixture staging-import package; production connector intentionally absent.
- [x] No mock output can be mistaken for live output.

### 8. Desktop UI and accessibility

- [x] Engineering operations-console design with project header, visible Mock/Live mode, sidebar, Gate Rail, status/footer, empty/loading/error states.
- [x] Pages for all required workflow areas: dashboard, projects, diagnostics, device, app setup, recon, method, selectors, capture, pilot, bulk, review, export, logs, settings.
- [x] Keyboard focus styling, semantic controls/headings, status text, reduced-motion handling, responsive minimum window constraints.
- [x] End-to-end browser test covers project, mock AVD/Appium, diagnostics, recon, method, selectors, one-question approval, pilot, bulk pause/resume, review, and staging export.
- [x] A second end-to-end browser test covers folder selection, probe, mapping approval, one-question approval, local pilot, pause/resume export, completion, and Android-stage bypass.
- [x] A real Electron smoke verifies the sandboxed preload bridge, all folder-selection IPC, project state, and restart persistence without falling back to browser mock data.

### 9. Quality, build, and packaging

- [x] Unit/integration tests for schemas, validation/hashing, method/screen/pilot gates, scroll merge, process redaction, ADB safety, checkpoint recovery, SQLite paths, network redaction, and export.
- [x] Local tests cover source immutability, signatures, explicit/invalid mappings, inline and relational fields, ambiguous media, exactly-50 gating, torn-tail resume, and mid-stream corruption refusal.
- [x] Formatting, ESLint, strict typecheck, and Vitest all pass.
- [x] Renderer/electron-vite production build succeeds.
- [x] Windows unpacked packaging succeeds using a dependency-free staged, fully bundled app; a static import guard rejects unresolved runtime packages.
- [x] Installed app smoke requires the real STEPWISE window and rejects JavaScript/error dialogs, module-not-found output, and premature exit.
- [x] Generate a STEPWISE placeholder icon, embed it in the packaged executable, extract it from the final artifact, and visually verify it.
- [x] Produce a self-signed development NSIS installer, verify its signer/thumbprint, install it silently, verify the expected app window, uninstall it, and remove the temporary installation.
- [ ] Replace the development signature with a publicly trusted CA-issued identity for external distribution. **External credential required.**
- [ ] Live installer/device smoke test in the authorized target environment. **External environment required.**

## Definition of completion for this environment

Mock mode, tests, build, unpacked packaging, and launch smoke must all pass. Items requiring a real authorized APK/session/device or signing identity remain explicitly unchecked and documented; they are not reasons to weaken safety or fabricate evidence.

## Progress-file update rule

After every substantial change, update:

1. This checklist if scope/status changed.
2. `progress/CURRENT_STATUS.md` with completed work, active task, blockers, and next command.
3. `progress/VERIFICATION_LOG.md` with commands and exact results.
4. `DEVELOPMENT_PLAN.md` when milestones or known limitations change.

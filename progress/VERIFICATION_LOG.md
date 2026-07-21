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
- Publicly trusted installer signing requires a CA-issued identity; the development installer uses an explicitly untrusted self-signed certificate.

## 2026-07-21 — Standalone local-package route

- `corepack pnpm check`: pass; Prettier, ESLint, strict TypeScript, and Vitest all passed.
- Vitest result: 11 test files, 46 tests passed.
- Focused local/checkpoint result: 2 files, 10 tests passed, including source mutation refusal, explicit mapping validation, inline/relational data, media ambiguity, exactly-50 gating, torn-tail recovery, and middle-corruption refusal.
- `corepack pnpm test:ui`: pass; 2 tests passed in 12.6 seconds.
- Local UI coverage: create project → select folder → metadata probe → mapping approval → one-question extraction/approval → exactly-50 pilot → start/pause/resume → synthetic completion → Android-stage bypass.
- The local workflow test used only browser mock fixtures. No real iMD probe, pilot, or bulk export was executed.
- Repository scan found no OpenAI/AI request implementation. The only production `fetch` calls are in the separately gated localhost Appium adapter; the Local Package route does not invoke it.
- `corepack pnpm package:win`: pass; main, preload, and renderer built and `release/win-unpacked` was regenerated.
- Packaged executable: `D:\Qbank\release\win-unpacked\STEPWISE QBank Extractor.exe`, 225,719,296 bytes.
- SHA-256: `2A18EED92361E68774F77F223662170E822A6051EE6C59533CCB0D929104D7A3`.
- Authenticode status: `NotSigned`.
- With `ELECTRON_RUN_AS_NODE` removed, the executable remained alive for eight seconds; smoke PID `5220` was stopped afterward.

## 2026-07-21 — Self-signed development installer

- Created `CN=STEPWISE Development` in `Cert:\CurrentUser\My` with a non-exportable RSA 3072-bit private key, valid through 2028-07-21.
- Certificate thumbprint: `98DFB2ADDD37A8C0F23CF3E802E7DB58535973FF`.
- `corepack pnpm check`: pass after NSIS/signing changes; 11 Vitest files and all 46 tests passed.
- Signed offline with no timestamp server; Electron Builder signed the application executable, elevation helper, uninstaller, and NSIS installer.
- Installer: `D:\Qbank\release\STEPWISE-QBank-Extractor-Setup-0.1.0-x64.exe`, 99,902,968 bytes, SHA-256 `ED771C9FD9A452596A0F225B0782996705633C67712BD32E5568802EABC5FFE5`.
- Unpacked executable: `D:\Qbank\release\win-unpacked\STEPWISE QBank Extractor.exe`, 225,723,000 bytes, SHA-256 `98C44F5C277195A582F69580C5FC8172141E38A41AB140E6E675C7DF04AEFB34`.
- Both artifacts contain signer `CN=STEPWISE Development` with the expected thumbprint. Authenticode reports an untrusted root, as expected for a self-signed certificate that was not added to Trusted Root.
- Exported only the public certificate to `D:\Qbank\release\STEPWISE-Development-Code-Signing.cer` (SHA-256 `455811A4765D1FD44E90979A5EB5EF8748ACA03A23DCBD82CC929623A77A0FCF`); no private key file exists.
- Installer smoke: silent install exit 0 → installed application alive after eight seconds → silent uninstall exit 0 → temporary `C:\tmp` installation removed.
- No real iMD probe, pilot, or bulk export was run during packaging or installer verification.

## 2026-07-21 — Installed-app dependency regression and corrected installer

- The previous installed-app smoke was insufficient: it only checked that an Electron process remained alive, so the main-process JavaScript error dialog produced by missing `zod` was incorrectly treated as success.
- Root cause: the dependency-free staging design requires every non-platform main-process dependency to be bundled, but `zod`, `@stepwise/extraction-local`, and `@stepwise/reporting` were absent from Electron Vite's main-process bundle exclusion list.
- Added the three missing bundle entries and a packaging-time static import guard. The emitted main/preload entry points now import only `electron` and Node built-ins at runtime.
- Added `corepack pnpm test:installer`, which installs into a unique OS temporary folder, launches with normal Electron mode, requires the `STEPWISE QBank Extractor` window, rejects error/JavaScript window titles and startup-exception output, terminates only processes under that install root, and silently uninstalls.
- `corepack pnpm check`: pass; 11 Vitest files and all 46 tests passed.
- `corepack pnpm build`: pass; main bundle increased to 617.39 kB because the required runtime packages are now embedded.
- Signed `corepack pnpm package:win`: pass with certificate thumbprint `98DFB2ADDD37A8C0F23CF3E802E7DB58535973FF`.
- `corepack pnpm test:installer`: pass; expected application window appeared after 12 seconds, no startup error was detected, and uninstall cleanup completed.
- Corrected installer: `D:\Qbank\release\STEPWISE-QBank-Extractor-Setup-0.1.0-x64.exe`, 99,941,552 bytes, SHA-256 `4FB83228A1B98177591F5A85FF58B8E55C793EC641D256CBFD0AA6BA05363D94`.
- Unpacked executable: `D:\Qbank\release\win-unpacked\STEPWISE QBank Extractor.exe`, 225,723,000 bytes, SHA-256 `98C44F5C277195A582F69580C5FC8172141E38A41AB140E6E675C7DF04AEFB34`.
- Both artifacts contain signer `CN=STEPWISE Development`, thumbprint `98DFB2ADDD37A8C0F23CF3E802E7DB58535973FF`; `UnknownError` remains expected because the self-signed root is not trusted.
- No real iMD probe, pilot, or bulk export was run during this regression verification.

## 2026-07-21 — Full release audit, real iMD pilot, and final installer

- Diagnosed the nonfunctional installed **Select folder** action: the packaged renderer had no secure preload bridge and silently used browser mock data (`C:\authorized\offline-package`).
- Corrected two preload defects: the main process referenced the wrong emitted extension, and sandboxed Electron renderers cannot load ESM preload imports. The preload is now bundled as `out/preload/index.cjs` while `sandbox`, `contextIsolation`, and `nodeIntegration: false` remain enforced.
- Added startup bridge verification, disabled Electron's silent mock fallback, added a package-time preload-entry check, and extended dependency checking to CommonJS `require()` calls.
- Added `corepack pnpm test:electron`: the real Electron app exposed all 24 typed preload methods, returned the chosen folder through the actual IPC handler with a controlled dialog result, persisted the local source, and restored the project/source after a full restart.
- Fixed metadata inspection so an unavailable optional SQLite virtual-table module does not discard usable tables. A regression test proves one uninspectable object does not hide a valid question mapping.
- Added deterministic legacy mapping for `Questions.corrAns`, `Questions.subId`, `Questions.sysId`, and answer rows in `Answers(qId, answerId, answerText)`. An undeclared join remains explicitly approval-bound.
- Real iMD metadata probe: 65 files, 7 SQLite databases, all seven `quick_check` results `ok`, 200 questions, 974 answer rows, and one mapping candidate. Optional `spellfix1` objects were reported as partial-metadata warnings without loading extensions.
- Read-only aggregate mapping verification: zero orphan answers, zero questions without answers, zero questions whose `corrAns` lacked a matching `answerId`, and 4–7 answers per question.
- Real one-question result: valid; four options; exactly one correct answer; explanation present; zero warnings; zero errors.
- Real exactly-50 pilot: 50 attempted, 50 complete, accepted `true`, and no gate reasons. Bulk export was not run.
- Source integrity before and after probe/one-question/pilot: 65-file aggregate SHA-256 `CB6992209FA546C07281419F4FE2C4F2FF73599165A4F8EEF3A8F60D6A257252`; unchanged.
- `corepack pnpm check`: pass; formatting, ESLint, strict TypeScript, 11 Vitest files, and all 48 tests passed.
- `corepack pnpm test:ui`: pass; both complete browser workflows passed.
- Final signed `corepack pnpm package:win`: pass. A transient installer file lock caused the first signing attempt to retry; final signature verification passed.
- `corepack pnpm test:installer`: pass; silent install, real STEPWISE window, no startup error, silent uninstall, and temporary cleanup passed.
- Final installer: `D:\Qbank\release\STEPWISE-QBank-Extractor-Setup-0.1.0-x64.exe`, 99,942,128 bytes, SHA-256 `094347A04D829F02A1A5AA03C46FE0A2DB7231D6FB6F098A608C58017FC320CE`.
- Final unpacked executable: `D:\Qbank\release\win-unpacked\STEPWISE QBank Extractor.exe`, 225,723,000 bytes, SHA-256 `98C44F5C277195A582F69580C5FC8172141E38A41AB140E6E675C7DF04AEFB34`.
- Both final artifacts contain signer `CN=STEPWISE Development`, thumbprint `98DFB2ADDD37A8C0F23CF3E802E7DB58535973FF`; `UnknownError` is the expected untrusted-root result for this self-signed development certificate.

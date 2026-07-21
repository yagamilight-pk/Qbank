# User guide

## Project setup

Open Projects, choose New project, name the workspace, identify provider and bank, and select Mock or Live mode. The header always shows the active project and mode. Project data, evidence, checkpoints, and exports remain isolated per project.

## Diagnostics and device

Run Diagnostics before live work. Review each tool, version, permission, disk, memory, and port result. The Emulator & Device page exposes controlled start/stop/restart and boot-wait actions; no root or image modification is offered.

## Local package workflow

### Preparing the copied iMD files

1. Close iMD so its databases are not changing while you copy them.
2. Copy the complete authorized package to a stable folder outside the STEPWISE installation directory. For example, use `D:\STEPWISE-Sources\imd-files`. The folder can be on any readable local drive; it does not need to be placed inside `D:\Qbank`.
3. Keep the original hierarchy intact. Select the outer folder containing files such as `DBs.db`, checksum/manifest files, and the bank subfolder such as `nbme-3-8`. Do not select only an individual `.db` file or only the media subfolder.
4. Treat this folder as the read-only source. Do not choose the same folder for output, and do not edit files in it while STEPWISE is running.

### Selecting the folder in STEPWISE

1. Install and open the latest STEPWISE build.
2. Open **Projects**, create a project for this bank, and use the authorized/live mode for real iMD content. This project isolates the mapping, approvals, checkpoints, and output.
3. Open **Local package** in the sidebar. Android/Appium pages are not used for this route.
4. Click **Select folder** and choose the copied outer `imd-files` folder. The path shown afterward must be your real selected path. `C:\authorized\offline-package` is test-only mock data and must never appear in the installed desktop workflow.
5. Click **Probe package**. This scans signatures and reads database schema, counts, keys, and indexes only; it does not read question stems or explanations.

For the verified iMD NBME database shape, the proposed mapping should identify `Questions.id`, `Questions.question`, `Questions.explanation`, `Questions.corrAns`, `Questions.mediaName`, `Questions.subId`, and `Questions.sysId`, with answer rows joined from `Answers.qId` to `Questions.id`, using `Answers.answerId` and `Answers.answerText`. Expand **Review and edit complete mapping** and verify those fields. Because this database does not declare the relationship as a SQLite foreign key, add a resolution note confirming that `Answers.qId` is the question identifier and `Questions.corrAns` matches `Answers.answerId`, then click **Approve reviewed mapping**. STEPWISE saves the approved profile with the project and restores it after restart.

### When question extraction actually starts

- **Select folder** saves the source path; it does not extract records.
- **Probe package** reads metadata only; it does not extract question content.
- **Run one-question test** is the first action that reads and normalizes a question record. Inspect the ID, stem, explanation, option count, exactly-one-correct-answer result, media state, evidence locator, warnings, and errors. Click **Approve comparison** only if it is correct.
- **Run 50-question pilot** reads exactly 50 stratified records. Bulk remains locked until the one-question comparison is approved and the pilot passes.
- **Start checkpointed export** begins extraction of the remaining bank. Use **Pause export**, **Stop safely**, or **Resume checkpointed export** as needed.

Run the one-question test and inspect the source ID, validation state, normalized stem/explanation, option/media counts, and evidence locator. Approve only a correct, non-invalid comparison. Next run the exactly-50 pilot. Export stays locked until both approvals pass. After the gate passes, use **Start checkpointed export**, **Pause export**, **Stop safely**, or **Resume checkpointed export**. These are UI controls; PowerShell is not part of the normal workflow.

All Android-only pages show **Not required for Local Package** while this route is active. The local route does not use Android, ADB, Appium, emulator, WebView, OCR, network traffic, or AI services.

STEPWISE writes probe reports, mapping evidence, pilot records, checkpoints, and exports only to its app-managed project workspace, never into the selected source folder. Keep generated output private because it contains extracted question content.

## Reconnaissance

Run the reconnaissance card to capture package/activity candidates, a redacted hierarchy, WebView HTML, network candidates, and a provenance manifest. Use JADX only for read-only clue searches after confirming an authorized APK.

## Selector mapping

Selector Studio ranks resource IDs, accessibility labels, semantic roles, text, XPath, and coordinates in that order. Save the profile only after mapping stem, option container, option text/label, submit, correct marker, explanation, taxonomy, media, and next controls. Profiles are versioned and persisted in SQLite.

## One-question workflow

Run the 15-stage capture. Inspect before/selected/result/explanation evidence, source comparison, normalized fields, validation status, and scroll completion. Approve, reject, or leave for review. Approval writes the normalized record to append-safe JSONL and unlocks the pilot.

## Pilot

Run exactly 50 synthetic or live records. The gate requires at least 48 complete records, reliable correct-answer detection, understood failures and retry paths, no silent truncation, verified resume/deduplication, media tracking, and hashing. An override is possible only with a specific documented reason and is auditable.

## Bulk extraction

Start only after the pilot passes. One conservative worker is the default. Use pause/resume/stop/retry deliberately; checkpoints are written after each accepted record and repeated resume does not duplicate IDs or hashes. Monitor progress, estimated completion, retries, failures, rate-limit warnings, and disk space.

## Review and export

Review Queue groups `needs-review`, invalid, duplicate, OCR, media, and method-change records with evidence and operator notes. Approvals/rejections/retries create audit events. Export creates validated JSONL, review/failure streams, media, reports, provenance, and an optional fixture staging-import package; no production import connector exists.

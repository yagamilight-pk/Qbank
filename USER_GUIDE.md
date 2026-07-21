# User guide

## Project setup

Open Projects, choose New project, name the workspace, identify provider and bank, and select Mock or Live mode. The header always shows the active project and mode. Project data, evidence, checkpoints, and exports remain isolated per project.

## Diagnostics and device

Run Diagnostics before live work. Review each tool, version, permission, disk, memory, and port result. The Emulator & Device page exposes controlled start/stop/restart and boot-wait actions; no root or image modification is offered.

## Local package workflow

For a complete copied iMD package, open **Local package** instead of configuring Android. Select the authorized folder, run the metadata-only probe, expand and review the proposed mapping, then approve it. STEPWISE saves that mapping with the project so the same bank does not need to be mapped again after restart.

Run the one-question test and inspect the source ID, validation state, normalized stem/explanation, option/media counts, and evidence locator. Approve only a correct, non-invalid comparison. Next run the exactly-50 pilot. Export stays locked until both approvals pass. After the gate passes, use **Start checkpointed export**, **Pause export**, **Stop safely**, or **Resume checkpointed export**. These are UI controls; PowerShell is not part of the normal workflow.

All Android-only pages show **Not required for Local Package** while this route is active. The local route does not use Android, ADB, Appium, emulator, WebView, OCR, network traffic, or AI services.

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

# Architecture

## Package boundaries

- `schemas`: Zod schemas, normalized-question v1, project, diagnostics, pilot, bulk, IPC input, and migration contracts.
- `domain`: method priority, screen classification, pilot gate, typed operational results, repository/secret interfaces.
- `project-store`: transactional SQLite metadata, audit events, selector/correction history, project workspaces, atomic evidence files.
- `process-runner`: argument-array process execution, lifecycle/PID tracking, timeouts, cancellation, output redaction, cleanup.
- `adb`, `emulator`, `appium`, `jadx`, `network-observation`, and `diagnostics`: narrow live adapters with mock-safe boundaries.
- `extraction-core`: 15-stage one-question state machine, selector ranking, scroll merging, method approval, synthetic pilot/bulk engine.
- `extraction-local`: signature scan, metadata-only SQLite probe, explicit relational/inline mappings, read-only normalization, media verification, exactly-50 pilot, and checkpointed JSONL export.
- `extraction-*`: local, API, WebView, native, and OCR adapters. OCR is a review-only fallback.
- `validation`, `media`, `checkpointing`, `reporting`, and `import-export`: deterministic record checks, media checksums, append-safe recovery, reports, and staging-only artifacts.

## Main / preload / renderer

The renderer receives only the typed `StepwiseApi` exposed by preload. Node integration is off, context isolation and sandboxing are on, web security is on, navigation is denied, permission requests are denied, and only HTTPS external links are handed to the OS shell. The renderer cannot import system-command packages, read arbitrary paths, access SQLite, or see credentials.

The Electron main process owns `StepwiseService`, SQLite, files, process execution, adapters, logs, and the OS-backed `SafeStorageSecretStore`. Every IPC payload is parsed with Zod before a service method is called.

## Data flow

Android route: `Project → diagnostics → reconnaissance evidence → method approval → selector profile → one-question capture → source comparison → pilot gate → checkpointed bulk → review/audit → export`.

Local route: `Project → select copied folder → metadata-only probe → explicit persisted mapping → one-question source comparison → exactly-50 pilot gate → checkpointed local export → review/audit`.

Selecting a complete local package marks Android stages as not required. The local service does not call the ADB, Appium, emulator, WebView, network-observation, or OCR adapters.

`accepted.jsonl` is append-safe. Evidence is written under the project workspace with path containment checks. Export writes `questions.jsonl`, `needs-review.jsonl`, `failures.jsonl`, media, validation HTML/JSON, provenance, and (when selected) a fixture staging package.

## Extraction state machine

The one-question machine enforces the ordered stages `navigate`, before/selected/result screenshots, answer submission, correct-answer detection, explanation/taxonomy/media capture, normalize, validate, compare, and operator decision. Scroll segments are merged only with overlap de-duplication and retained evidence; an explicit final segment is required to mark content complete.

## Checkpoint and failure recovery

Every accepted bulk record updates a JSON checkpoint and append-safe output. Recovery reads complete JSONL lines and discards only a torn final line. Partition ownership prevents two workers from claiming the same queue. Retries are bounded and support exponential backoff with jitter, session-expiry detection, controlled application/emulator restart hooks, and a failure evidence bundle containing screen, hierarchy, WebView HTML, error, recent log, and worker state.

Local export saves a checkpoint after each processed record, verifies copied media checksums before rename, deduplicates resumed IDs/hashes, and supports start/pause/stop/resume from the Local Package UI. Corruption in the middle of JSONL is surfaced instead of discarded.

## Hash and normalization rules

Content hashes use canonical JSON `stepwise-question-content-v1`: NFC text, normalized line endings/Unicode spaces, plain text derived from HTML, lower-cased provider/bank, normalized option labels/text/explanations, objective, references, and media identity/checksums. Timestamps, provenance paths, selector versions, and source question IDs are excluded so duplicate content across IDs is detectable. Stem fingerprints additionally lowercase and remove punctuation for possible-duplicate review.

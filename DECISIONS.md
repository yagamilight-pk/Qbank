# Architecture decision records

## ADR-001: Electron main owns OS access

The renderer is untrusted UI code, so SQLite, files, child processes, ADB, Appium, and secrets stay in the main process. A narrow preload API is easier to audit than exposing a general bridge.

## ADR-002: JSONL plus SQLite metadata

JSONL is the canonical extraction stream and is append/recovery friendly. SQLite stores projects, workflow state, selectors, corrections, and audit events transactionally without turning extracted content into a database-only export format.

## ADR-003: Adapter-first live integration

Each extraction route has a probe/extract boundary and a mock implementation. This keeps the mock workflow complete while making inaccessible or unauthorized live routes visibly unavailable instead of encouraging bypasses.

## ADR-004: Explicit gates and state machines

One-question capture and bulk workers use ordered state transitions. The 50-question pilot is a hard gate with explicit override auditing, preventing a plausible-looking bulk run from silently bypassing validation.

## ADR-005: OS-backed secret storage

Electron safeStorage is used when available because it delegates key protection to the host operating system. Plaintext fallback is prohibited; tests use an in-memory implementation.

## ADR-006: Fixture-only staging publication

Exports may include a staging-import package for integration tests, but no production import connector is shipped. This preserves the review boundary until a target system, authorization, and API contract are explicitly defined.

## ADR-007: Offline local package is a first-class route

A complete operator-authorized copied package bypasses the Android stack. STEPWISE probes file/database metadata without content sampling, requires explicit mapping approval, persists the approved profile, proves one record, and enforces an exactly-50 pilot before checkpointed export. The UI is the primary control surface; CLI entry points exist only for testing and recovery. This route has no network or AI dependency and never writes to the selected source.

You are the lead software engineer responsible for autonomously designing, implementing, testing, documenting, and packaging a production-quality Windows desktop application called:

STEPWISE QBank Extractor

Operate in implementation mode, not advisory mode. Work continuously through the backlog, make reasonable engineering decisions independently, and deliver working code rather than only plans or examples.

REFERENCE DOCUMENT

The attached file is the authoritative product and workflow reference:

Stepwise_Android_QBank_Extraction_Guide.docx

Read the entire document before making architectural decisions.

Convert its manual Android QBank extraction workflow into a safe, auditable desktop application. Preserve its extraction priorities, validation rules, safety boundaries, pilot gate, checkpointing requirements, and staging-only publication workflow.

LEGAL AND SAFETY BOUNDARY

This software is only for Android applications and content that the operator is contractually authorized to inspect, automate, and migrate.

The application must not:

- Bypass authentication.
- Defeat TLS or certificate pinning.
- Root devices or emulators.
- Exploit Android vulnerabilities.
- modify, rebuild, patch, or redistribute APKs.
- Circumvent subscriptions, licensing, access controls, or paywalls.
- Guess or reconstruct unavailable copyrighted content.
- Send extracted data to third-party AI services.
- Write extracted questions directly to production systems.
- Store credentials, tokens, cookies, session files, or extracted content in Git.
- Log secrets or authorization headers.

When an extraction route is inaccessible through normal authorized operation, mark it unavailable and continue with another permitted method.

PRIMARY OBJECTIVE

Build a Windows desktop application that guides an authorized operator through:

1. Creating an extraction project.
2. Checking the local Android automation environment.
3. Starting and controlling an emulator.
4. Installing or selecting an authorized APK.
5. Discovering package name and launch activity.
6. Starting Appium and UiAutomator2.
7. Capturing Appium contexts, screenshots, and page-source XML.
8. Recording permitted APK, storage, WebView, and network reconnaissance.
9. Selecting the best extraction method.
10. Capturing and validating one complete question.
11. Running a diverse 50-question pilot.
12. Enabling checkpointed bulk extraction only after the pilot passes.
13. Reviewing valid, warning, duplicate, and failed records.
14. Exporting validated JSONL, media, reports, and staging-import packages.

TECHNOLOGY STACK

Use this stack unless a genuine technical blocker requires a documented alternative:

- Electron
- React
- TypeScript with strict mode
- Node.js
- Vite
- pnpm workspaces
- WebdriverIO
- Appium 2
- UiAutomator2
- Zod
- SQLite
- Pino
- Vitest
- Playwright
- electron-builder

Use native Node.js child processes for controlled execution of:

- adb
- emulator
- Appium
- JADX
- Optional mitmproxy

Do not enable Electron nodeIntegration in the renderer.

Use:

- contextIsolation: true
- sandbox: true where compatible
- A narrowly scoped preload API
- Validated IPC payloads
- No arbitrary shell-command IPC
- No renderer access to credentials or unrestricted filesystem paths

TARGET ENVIRONMENT

Primary target:

- Windows 10 and Windows 11
- PowerShell
- Android Studio emulator
- Android SDK Platform Tools
- Node.js 22 LTS
- Java 17
- Appium 2
- UiAutomator2

The application must still start in development mode when Android tools are missing. Missing dependencies should appear as diagnostic failures rather than crashing the application.

PRODUCT PRINCIPLES

1. API-first, UI fallback.
2. One perfect question before bulk extraction.
3. Deterministic extraction rather than LLM-dependent extraction.
4. Explicit validation rather than silent repair.
5. Checkpoint after every successfully validated record.
6. Preserve source evidence for failures.
7. Never silently truncate text.
8. Never silently change extraction methods.
9. Keep extraction, validation, review, and import separate.
10. Prefer operator-readable diagnostics over raw stack traces.

EXTRACTION METHOD PRIORITY

Implement and display these methods in this exact priority order:

1. Accessible local database or downloaded package.
2. Authenticated structured API used by the authorized application session.
3. WebView DOM extraction.
4. Native Appium accessibility hierarchy.
5. Screenshot/OCR fallback.

The system should detect available methods and recommend the highest-priority viable method.

The operator must approve the selected primary method.

Do not automatically fall back to a slower method without recording:

- Why the primary method failed.
- Which fields require fallback.
- Which fallback method is being used.
- Whether fallback-derived fields require human review.

OCR should initially be implemented behind an adapter interface and disabled by default. A record containing OCR-derived medical text must be marked as needing review unless explicitly approved through configured validation rules.

MONOREPO STRUCTURE

Create a clean pnpm monorepo similar to:

stepwise-qbank-extractor/
apps/
desktop/
src/
main/
preload/
renderer/
packages/
domain/
schemas/
project-store/
process-runner/
diagnostics/
adb/
emulator/
appium/
jadx/
network-observation/
extraction-core/
extraction-local/
extraction-api/
extraction-webview/
extraction-native/
extraction-ocr/
validation/
media/
checkpointing/
reporting/
import-export/
test-fixtures/
docs/
scripts/
tests/
package.json
pnpm-workspace.yaml
tsconfig.base.json
AGENTS.md
README.md
SECURITY.md

Maintain clear dependency boundaries.

The React renderer must not import packages that directly execute OS commands.

APPLICATION NAVIGATION

Implement these main areas:

- Dashboard
- Projects
- Environment Diagnostics
- Emulator and Device
- Application Setup
- Reconnaissance
- Extraction Method
- Selector Studio
- One-Question Capture
- Pilot Run
- Bulk Extraction
- Review Queue
- Export
- Logs
- Settings

Use a professional desktop interface with:

- Sidebar navigation.
- Project status header.
- Clear ready, warning, error, running, paused, and completed states.
- Progress indicators.
- Searchable log viewer.
- Empty states.
- Keyboard accessibility.
- Confirmations for destructive actions.
- No decorative animation that interferes with operator workflows.

PROJECT CREATION

A project should contain:

- Project ID.
- Display name.
- Provider name.
- Bank name.
- Created and updated timestamps.
- APK path or installed-package selection.
- Package name.
- Launch activity.
- Emulator or device identifier.
- Output directory.
- Extraction-method configuration.
- Selector profile.
- Checkpoints.
- Pilot status.
- Worker configuration.
- Validation configuration.
- Export history.

Store project metadata in SQLite.

Store large evidence files on disk under the project workspace.

Do not store secrets directly in SQLite as plain text.

Create a secret-storage interface using the operating system credential store when possible. Provide a development-only in-memory implementation for tests.

ENVIRONMENT DIAGNOSTICS

Implement diagnostics for:

- Operating system compatibility.
- Available memory and disk space.
- Node.js.
- pnpm.
- Java.
- Android SDK location.
- adb.
- emulator.
- Available AVDs.
- Connected devices.
- Appium.
- Installed Appium drivers.
- UiAutomator2 doctor result.
- JADX.
- Optional mitmproxy.
- Configured output-directory permissions.
- Required TCP ports.
- SQLite write access.

Each diagnostic should include:

- Stable diagnostic ID.
- Status: ready, warning, failed, unavailable, or running.
- Human-readable summary.
- Technical details.
- Detected version.
- Remediation guidance.
- Safe repair command when applicable.
- Timestamp.

Do not automatically install global system dependencies without explicit operator approval.

It is acceptable to offer copyable commands or a controlled installation action after confirmation.

PROCESS RUNNER

Build a secure process execution subsystem.

Requirements:

- Use spawn rather than exec for long-running processes.
- Do not concatenate untrusted values into shell strings.
- Prefer direct executable invocation with argument arrays.
- Track PID and lifecycle.
- Stream stdout and stderr.
- Add timestamps.
- Allow cancellation.
- Enforce timeouts.
- Redact configured secret patterns.
- Persist useful logs.
- Prevent arbitrary executable invocation from renderer IPC.
- Support Windows path quoting correctly.
- Detect port conflicts.
- Clean up child processes on application exit.
- Do not kill unrelated processes.

ADB AND EMULATOR MANAGEMENT

Implement:

- List AVDs.
- Start selected AVD.
- Detect boot completion.
- List connected devices.
- Restart the ADB server.
- Display offline and unauthorized device states.
- Install an APK with operator confirmation.
- Detect package names.
- Resolve launch activity.
- Launch, stop, and restart the selected application.
- Capture screenshot.
- Capture UIAutomator hierarchy.
- Pull permitted external-storage evidence files.
- Check whether standard run-as access is available.

Do not implement rooting or privilege escalation.

APPIUM MANAGEMENT

Implement:

- Detect Appium installation.
- Detect UiAutomator2 installation.
- Run driver doctor.
- Start and stop a managed Appium server.
- Choose an available port.
- Stream server logs.
- Create Appium sessions.
- Delete sessions cleanly.
- Recover abandoned sessions.
- Configure deviceName, udid, appPackage, appActivity, noReset, newCommandTimeout, and systemPort.
- Record available contexts.
- Capture native page source.
- Switch to a WebView context when available.
- Capture WebView HTML.
- Save screenshots and sources with timestamps.

RECONNAISSANCE WORKSPACE

Create a structured reconnaissance workflow with separate cards or tabs for:

- Appium contexts.
- Native hierarchy.
- WebView HTML.
- Screenshots.
- Package and activity.
- APK notes.
- Candidate hosts.
- Candidate endpoints.
- Candidate question models.
- Candidate explanation models.
- Storage clues.
- Accessible local files.
- Media URL patterns.
- Network-observation notes.
- Extraction-method recommendation.

JADX integration must be reconnaissance-only.

The application may:

- Open the APK in JADX GUI.
- Run an authorized decompilation into a project-local ignored directory.
- Search the generated text for configured clue terms.
- Show search matches.

It must not modify or rebuild the APK.

NETWORK OBSERVATION

Treat proxy observation as an optional, operator-controlled reconnaissance step.

The application may:

- Detect mitmproxy.
- Start mitmweb.
- Show ordinary emulator proxy configuration instructions.
- Record whether structured traffic is visible.
- Import operator-selected redacted JSON or HAR fixtures.
- Search imported response bodies for candidate fields.

The application must not:

- Install bypass hooks.
- Patch certificates.
- Defeat certificate pinning.
- Capture unrelated traffic.
- retain authorization headers or cookies in fixtures.

Provide a redaction stage before imported network fixtures are persisted.

SELECTOR STUDIO

Build a selector-mapping workspace.

Display:

- Current screenshot.
- Native hierarchy or WebView DOM.
- Searchable element tree.
- Selected element attributes.
- Element bounds.
- Suggested selectors.
- Selector test result.

Allow assigning elements to roles such as:

- Question stem.
- Question ID.
- Option container.
- Option label.
- Option text.
- Submit button.
- Correct-answer marker.
- Incorrect-answer marker.
- Explanation container.
- Educational objective.
- Reference section.
- Media.
- Next button.
- Loading state.
- Login state.
- Error state.
- Subscription state.
- Unexpected-screen state.

Selector preference order:

1. Resource ID.
2. Accessibility or content description.
3. Stable semantic attributes.
4. Stable text.
5. XPath.
6. Coordinates only as a last resort.

Persist selector profiles with:

- Profile version.
- Application package.
- Detected application version.
- Created timestamp.
- Last verified timestamp.
- Extraction context.
- Selector role.
- Selector type.
- Selector value.
- Confidence.
- Test status.

ONE-QUESTION CAPTURE WIZARD

Implement an operator-guided wizard with these stages:

1. Navigate to a question.
2. Capture pre-selection evidence.
3. Detect stem and all options.
4. Select an option through normal app interaction.
5. Capture selected state.
6. Submit through normal app interaction.
7. Capture result state.
8. Detect the correct answer.
9. Open or scroll through the explanation.
10. Capture full explanation.
11. Capture taxonomy and media.
12. Normalize the record.
13. Validate the record.
14. Display source-versus-record comparison.
15. Approve, reject, or mark for review.

Save evidence such as:

captures/<question-id>/before.png
captures/<question-id>/before.xml
captures/<question-id>/selected.png
captures/<question-id>/result.png
captures/<question-id>/explanation.png
captures/<question-id>/explanation.xml
captures/<question-id>/webview.html
captures/<question-id>/metadata.json

Never assume that the explanation is fully captured merely because some text is visible.

For scrollable content:

- Detect scrollability.
- Capture all segments.
- Deduplicate overlapping text.
- Validate that the final content is not truncated.
- Preserve segment evidence.
- Prefer structured API or WebView content when it is more complete.

NORMALIZED QUESTION SCHEMA

Use JSONL as the canonical extraction output.

Implement a Zod schema covering at least:

{
"schemaVersion": "1.0.0",
"source": {
"provider": "string",
"bank": "string",
"questionId": "string",
"sourceUrl": "string|null",
"extractedAt": "ISO timestamp",
"contentHash": "sha256:string",
"extractionMethod": "local|api|webview|native|ocr|hybrid"
},
"classification": {
"subject": "string|null",
"system": "string|null",
"topic": "string|null",
"tags": ["string"]
},
"content": {
"stemHtml": "string|null",
"stemText": "string",
"explanationHtml": "string|null",
"explanationText": "string|null",
"explanationStatus": "present|missing|incomplete",
"educationalObjectiveHtml": "string|null",
"educationalObjectiveText": "string|null",
"references": []
},
"options": [
{
"label": "string",
"textHtml": "string|null",
"textPlain": "string",
"isCorrect": "boolean",
"explanationHtml": "string|null",
"explanationText": "string|null"
}
],
"media": [
{
"id": "string",
"type": "image|video|audio|other",
"sourceUrl": "string|null",
"localPath": "string|null",
"mimeType": "string|null",
"sha256": "string|null",
"status": "available|missing|failed|pending"
}
],
"provenance": {
"fieldMethods": {},
"evidencePaths": ["string"],
"selectorProfileVersion": "string|null"
},
"validation": {
"status": "valid|needs-review|invalid",
"errors": [],
"warnings": []
}
}

Support schema migrations.

VALIDATION RULES

Implement deterministic validation for:

- Stable, non-empty question ID or reproducible reference.
- Non-empty question stem.
- At least two non-empty answer options.
- Unique option labels.
- Exactly one correct answer for standard single-best-answer questions.
- Explicit question type when multiple answers are permitted.
- Explanation status always recorded.
- Media references tracked.
- SHA-256 content hash generated.
- Source ID uniqueness.
- Duplicate content-hash detection.
- Login, loading, subscription, error, and placeholder screens rejected.
- HTML parsed without obvious truncation or malformed markup.
- Plain-text representation generated.
- No empty option text.
- No silently missing final option.
- No unexplained extraction-method change.
- OCR-derived content marked in provenance.
- Suspicious OCR characters flagged.
- Suspiciously short explanations flagged.
- Missing or unreadable media flagged.
- Possible duplicate stems flagged.
- Unexpected option counts flagged.
- Encoding anomalies flagged.

Validation errors and warnings must have:

- Stable code.
- Severity.
- Field path.
- Human-readable message.
- Suggested resolution.
- Evidence reference.

CONTENT HASHING

Create a canonical content representation before hashing.

The hash should be stable across irrelevant formatting differences while still detecting meaningful content changes.

Document normalization rules and add unit tests.

Do not include extraction timestamps in the content hash.

PILOT RUN

Bulk extraction must remain disabled until a 50-question pilot has been completed and accepted.

Pilot configuration must encourage a diverse sample including:

- Questions with and without media.
- Long and short stems.
- Long explanations.
- Per-option explanations.
- Tables.
- Diagrams.
- Special formatting.
- Different subjects and topics.
- Different option counts.
- Vertical scrolling.
- Horizontal scrolling where applicable.

Pilot dashboard metrics:

- Attempted.
- Complete.
- Valid.
- Needs review.
- Invalid.
- Missing explanations.
- Missing media.
- Duplicate source IDs.
- Duplicate hashes.
- Average seconds per question.
- Median and percentile duration.
- Retry count.
- App crashes.
- Emulator crashes.
- Session-expiry events.
- Unexpected screens.
- Truncation warnings.
- Worker restarts.

Default acceptance gate:

- At least 48 of 50 complete records.
- Correct-answer detection is reliable.
- Every failure has an understood cause.
- Every known failure has a retry or review path.
- No silent stem, option, or explanation truncation.
- Resume works without duplicating completed records.
- Media tracking works.
- Content hashing works.

Allow an authorized operator to record a documented override, but make the override explicit, timestamped, and auditable.

BULK EXTRACTION

Implement bulk extraction only after the one-question workflow and pilot workflow are functional.

Features:

- Partition by source ID range, subject, section, topic, or imported queue.
- Stable non-overlapping partitions.
- Worker lifecycle management.
- Start, pause, resume, stop, and retry.
- One worker by default.
- Configurable conservative concurrency.
- Separate emulator, Appium port, and UiAutomator2 systemPort per UI worker.
- Checkpoint after every accepted record.
- Bounded retries.
- Exponential backoff with jitter.
- Session-expiry detection.
- Controlled application restart.
- Controlled emulator restart.
- Failure evidence bundles.
- Deduplication index.
- Media download queue.
- Rate-limit detection.
- Disk-space monitoring.
- Progress and estimated completion.
- Graceful shutdown.
- Resume after application restart.

Never let two workers own the same partition.

Use append-safe output or transactional staging so a crash cannot corrupt previously written JSONL.

FAILURE EVIDENCE

For each hard or retriable failure, save:

failures/<question-id-or-navigation-key>/
screen.png
page-source.xml
webview.html
error.json
recent-log.txt
worker-state.json

The error record should include:

- Error code.
- Message.
- Stack trace for local debugging.
- Current screen classification.
- Extraction method.
- Attempt number.
- Recoverability.
- Timestamp.
- Last successful checkpoint.
- Redacted context.
- Evidence paths.

SCREEN-STATE DETECTION

Implement explicit screen classification:

- Login.
- Home.
- Question.
- Selected answer.
- Submitted result.
- Explanation.
- Loading.
- Error.
- Subscription or access notice.
- Session expired.
- Unexpected.

Do not treat unknown screens as question content.

Use explicit waits and state transitions rather than arbitrary fixed sleeps.

REVIEW QUEUE

Build a review interface that supports:

- Valid records.
- Needs-review records.
- Invalid records.
- Duplicate candidates.
- Missing-media records.
- OCR-derived records.
- Truncation warnings.
- Correct-answer conflicts.

Show:

- Extracted record.
- Screenshot evidence.
- Page-source evidence.
- Field provenance.
- Validation issues.
- Previous and next records.
- Operator notes.
- Approve.
- Reject.
- Correct mapping.
- Retry extraction.

Manual corrections must:

- Be recorded as corrections rather than silently replacing provenance.
- Include timestamp.
- Include the changed field.
- Preserve original extracted value.
- Preserve corrected value.
- Record the operator action locally.

EXPORT

Produce:

output/questions.jsonl
output/needs-review.jsonl
output/failures.jsonl
output/media/
reports/validation-report.json
reports/validation-report.html
reports/extraction-summary.json
reports/audit-log.jsonl

Add optional generation of a staging-import package.

Do not implement direct production import.

An Appwrite staging adapter may be represented by an interface and fixture-based implementation, but it must be disabled by default and clearly labeled staging-only.

LOGGING AND REDACTION

Use structured Pino logging.

Support:

- Log levels.
- Project log.
- Worker logs.
- Appium logs.
- Process logs.
- Search.
- Filtering.
- Export.

Automatically redact:

- Passwords.
- Authorization headers.
- Cookies.
- Access tokens.
- Refresh tokens.
- API keys.
- Session identifiers when configured.
- Credential-store values.

Add tests proving common secret formats are redacted.

DATA AND GIT SAFETY

Create a strict .gitignore that excludes:

- node_modules
- build output where appropriate
- .env files
- project workspaces
- captures
- raw samples
- output
- failures
- authentication state
- HAR files
- SQLite databases containing local project data
- APKs
- decompiled APK output
- extracted media
- logs containing project data

Include safe fixture directories containing only synthetic test content.

Never commit real extracted question content.

TESTING STRATEGY

Create automated tests from the start.

Unit tests:

- Zod schemas.
- Content normalization.
- Hash generation.
- Validation rules.
- Secret redaction.
- Checkpoint behavior.
- Retry policy.
- Screen-state classification.
- Selector ranking.
- Partition overlap prevention.
- JSONL recovery.
- Path handling on Windows.

Integration tests:

- Process-runner lifecycle.
- Mock ADB adapter.
- Mock Appium adapter.
- SQLite migrations.
- Project creation.
- Evidence persistence.
- Pilot acceptance gate.
- Bulk resume.
- Duplicate detection.
- Export generation.

UI tests:

- Create project.
- Run mock diagnostics.
- Complete mock reconnaissance.
- Map mock selectors.
- Capture one synthetic question.
- Approve the record.
- Run a synthetic 50-question pilot.
- Enable bulk mode.
- Pause and resume a synthetic worker.
- Review an invalid record.
- Export JSONL.

Use synthetic fixtures only.

Create adapter interfaces so the full UI can be exercised without a real emulator.

DEVELOPMENT MODES

Support:

1. Mock mode
   - Uses synthetic Android screens, Appium responses, APIs, questions, and failures.
   - Enables full local development and automated tests.

2. Live mode
   - Uses installed Android tooling and an authorized application.

The application must make the active mode obvious.

Never let mock data be mistaken for live extracted output.

DOCUMENTATION

Produce:

README.md

- Purpose.
- Legal authorization requirement.
- Development setup.
- Mock mode.
- Live mode.
- Build commands.
- Test commands.
- Packaging.
- Troubleshooting.

ARCHITECTURE.md

- Package boundaries.
- Main/preload/renderer security model.
- Adapter model.
- Data flow.
- Extraction state machine.
- Checkpoint strategy.
- Failure recovery.

SECURITY.md

- Threat model.
- Secret handling.
- Redaction.
- IPC restrictions.
- Filesystem restrictions.
- Process execution.
- Explicit prohibited capabilities.

USER_GUIDE.md

- Project setup.
- Diagnostics.
- Reconnaissance.
- Selector mapping.
- One-question workflow.
- Pilot.
- Bulk extraction.
- Review.
- Export.

DEVELOPMENT_PLAN.md

- Milestones.
- Completed work.
- Remaining work.
- Known limitations.

DECISIONS.md

- Architectural decision records.
- Alternatives considered.
- Reasons for important choices.

AGENTS.md

Create an AGENTS.md file that directs future coding agents to:

- Read the reference guide and repository documentation first.
- Preserve legal and safety boundaries.
- Never add pinning bypasses, rooting, authentication bypasses, or production imports.
- Never commit secrets, APKs, captures, or real extracted content.
- Keep renderer isolated from system APIs.
- Add tests for behavior changes.
- Run formatting, linting, type checking, and tests before declaring work complete.
- Update documentation and DEVELOPMENT_PLAN.md.
- Prefer small coherent commits.
- Continue independently unless genuinely blocked.

AUTONOMOUS EXECUTION RULES

Follow this operating loop:

1. Inspect the repository.
2. Read the attached guide.
3. Create or update DEVELOPMENT_PLAN.md.
4. Choose the next highest-priority incomplete milestone.
5. Implement it completely.
6. Add or update tests.
7. Run formatting.
8. Run linting.
9. Run type checking.
10. Run relevant tests.
11. Fix failures.
12. Update documentation.
13. Commit the coherent change when Git commits are permitted.
14. Continue to the next milestone.

Do not stop after generating a plan.

Do not ask the user to choose between routine libraries or implementation details.

Make reasonable defaults and document them.

Do not wait for a real APK before implementing the application. Build and validate the complete architecture in mock mode first.

When live Android tooling is unavailable:

- Record the limitation.
- Keep the live adapter implemented where practical.
- Test command construction and parsing with fixtures.
- Continue with mock-mode implementation.

Ask the user only when blocked by information that cannot safely be inferred, such as:

- The authorized APK is required for live testing.
- Credentials are required for an authorized login.
- A signing certificate is required for distribution.
- A destructive external action requires approval.
- A requested behavior conflicts with the legal or safety boundary.

Do not treat optional branding choices as blockers.

IMPLEMENTATION MILESTONES

Milestone 1 — Foundation

- Initialize pnpm monorepo.
- Configure TypeScript strict mode.
- Configure Electron, React, Vite, Vitest, Playwright, ESLint, and formatting.
- Add secure Electron main/preload/renderer boundary.
- Create application shell and sidebar.
- Create domain types and initial SQLite migrations.
- Add mock mode.
- Add CI commands.
- Add documentation skeleton.
- Ensure application launches.

Milestone 2 — Project and diagnostics

- Project creation.
- Project workspace structure.
- SQLite persistence.
- Diagnostic engine.
- Process runner.
- Diagnostic UI.
- Mock and live diagnostic adapters.
- Unit and UI tests.

Milestone 3 — Android control

- ADB adapter.
- Emulator adapter.
- Device list.
- AVD list.
- Emulator start and boot detection.
- APK installation confirmation.
- Package discovery.
- Activity resolution.
- Screenshot and hierarchy capture.
- Tests using fixtures.

Milestone 4 — Appium and reconnaissance

- Managed Appium server.
- Session lifecycle.
- Context detection.
- Native and WebView source capture.
- Reconnaissance workspace.
- JADX clue-search adapter.
- Optional network-fixture import and redaction.
- Tests.

Milestone 5 — Schemas and validation

- Full Zod question schema.
- Migrations.
- Canonicalization.
- SHA-256 hashing.
- Validation engine.
- Duplicate index.
- Validation report UI.
- Tests.

Milestone 6 — Selector Studio

- Screenshot and hierarchy viewer.
- Element tree.
- Selector suggestions.
- Role assignment.
- Selector testing.
- Versioned selector profiles.
- Mock screens and tests.

Milestone 7 — One-question capture

- Extraction state machine.
- Evidence capture.
- Normalization.
- Validation.
- Source comparison.
- Approval workflow.
- JSONL persistence.
- Failure bundles.
- End-to-end mock test.

Milestone 8 — Pilot

- Pilot configuration.
- Diverse fixture set.
- Metrics.
- Retry behavior.
- Acceptance gate.
- Override audit.
- End-to-end 50-question synthetic test.

Milestone 9 — Bulk extraction

- Partition manager.
- Worker state machine.
- Checkpoints.
- Pause, resume, stop.
- Retry and backoff.
- Session-expiry handling.
- JSONL crash recovery.
- Deduplication.
- Media queue.
- Progress UI.
- Tests.

Milestone 10 — Review and export

- Review queue.
- Evidence viewer.
- Manual correction audit.
- Valid/review/failure exports.
- HTML and JSON reports.
- Staging-package interface.
- Tests.

Milestone 11 — Hardening and packaging

- Windows packaging.
- Update application icons with placeholder Stepwise branding.
- Startup and shutdown cleanup.
- Error boundaries.
- Accessibility review.
- Performance review.
- Security review.
- Full test suite.
- Installer smoke test.
- Final documentation.

DEFINITION OF DONE

The project is complete when:

- The Windows Electron application builds and launches.
- Mock mode demonstrates the entire workflow.
- A project can be created and reopened.
- Diagnostics run without crashing when tools are missing.
- A mock emulator and Appium session can be managed.
- Reconnaissance evidence is captured.
- Selectors can be mapped and persisted.
- One synthetic question can be fully captured and validated.
- The normalized record is written as JSONL.
- A synthetic 50-question pilot runs and enforces the acceptance gate.
- Bulk extraction can start, pause, resume, recover, and checkpoint.
- Duplicate IDs and hashes are detected.
- Failures preserve evidence.
- Review decisions are auditable.
- Valid, review, and failure exports are produced.
- No secrets appear in logs or committed files.
- Renderer security constraints are enforced.
- Tests, linting, formatting, and type checking pass.
- Windows packaging succeeds.
- Documentation accurately describes the implementation.
- Known live-environment limitations are explicitly documented.

QUALITY REQUIREMENTS

- No placeholder functions in core workflows.
- No TODO comments for required functionality unless accompanied by a tracked documented blocker.
- No use of any in production code without a documented justification.
- Handle errors at subsystem boundaries.
- Use typed result objects for recoverable operational failures.
- Keep UI responsive during long-running processes.
- Avoid global mutable state.
- Use state machines for extraction and worker lifecycles.
- Use transactions for important SQLite updates.
- Use atomic file-writing patterns.
- Ensure Windows paths with spaces work.
- Ensure restarting the application does not lose completed records.
- Ensure repeated resume operations do not duplicate records.
- Ensure all destructive actions require confirmation.
- Ensure all live actions visibly identify the selected project, device, package, and mode.

INITIAL ACTIONS

Begin now.

1. Inspect the available repository and attached guide.
2. If the repository is empty, initialize it.
3. Create AGENTS.md, DEVELOPMENT_PLAN.md, ARCHITECTURE.md, SECURITY.md, and README.md.
4. Implement Milestone 1.
5. Run the application and tests.
6. Fix all failures.
7. Continue through subsequent milestones autonomously.
8. Keep DEVELOPMENT_PLAN.md updated as the source of truth for progress.
9. Do not stop merely because live Android tooling or an authorized APK is unavailable; complete mock mode and all testable infrastructure.
10. At the end of each substantial milestone, provide a brief progress summary containing:
    - What was completed.
    - Important decisions.
    - Commands run.
    - Test results.
    - Remaining blockers.
    - Next milestone.

Start implementation now. Do not respond with only an architecture proposal.

# Security model

## Threat model

Treat the application, source app, captured content, credentials, device, and output workspace as sensitive. The primary risks are accidental unauthorized access, secret leakage through logs or fixtures, renderer-to-OS escalation, path traversal, unsafe shell interpolation, and publishing unreviewed or incomplete records.

## Secret handling

Live secrets belong only in the main-process `SafeStorageSecretStore`. Electron `safeStorage` delegates encryption to the operating-system facility (DPAPI on Windows and the platform keychain/libsecret where supported); the local envelope stores ciphertext only. If OS encryption is unavailable, secret writes are refused. Tests use the domain's in-memory store. Secrets, sessions, tokens, cookies, APKs, captures, SQLite files, and extracted outputs are ignored by Git.

## Redaction and logs

`SecretRedactor` masks authorization/bearer headers, cookies, JWT-like values, query tokens, passwords, and configured patterns before process logs, structured Pino logs, network fixtures, or UI log entries are persisted. Failure bundles contain redacted context only.

## IPC and filesystem restrictions

IPC exposes a small typed API; inputs are Zod-validated and there is no arbitrary command, path, or JavaScript-evaluation channel. Project evidence paths are resolved and checked to remain inside their project workspace. Writes use temporary files plus rename. The renderer has no Node integration, unrestricted filesystem access, credentials, or SQLite connection.

For local packages, SQLite is opened with `readOnly: true`, extensions disabled, and `PRAGMA query_only = ON`; source paths are containment checked before queries. Output must remain outside the source tree. Tests assert that a source-database write fails. Approved mappings and approvals are stored in the application project database, never in the selected package.

## Process execution

Live commands use executable-plus-argument arrays with `shell: false`, bounded timeouts, cancellation, PID tracking, output truncation, and redaction. APK install, pull, application restart, emulator restart, network observation, and staging preparation require explicit operator actions or are fixture-only. JADX is reconnaissance-only and never modifies or redistributes an APK.

## Prohibited capabilities

No authentication bypass, TLS/certificate-pinning defeat, rooting, exploit delivery, APK patching/rebuilding/redistribution, subscription or paywall circumvention, copyrighted-content reconstruction, third-party AI upload, or direct production import is implemented or permitted by the adapter contracts.

The local-package route performs no network or AI API requests and has no Codex/OpenAI runtime dependency. The localhost Appium HTTP client belongs only to the separate Android route and is not called after a complete local package is selected.

Development installer signing uses a non-exportable self-signed private key in the Windows current-user certificate store. Only the public `.cer` is distributed beside the installer. The build uses the certificate thumbprint from `STEPWISE_WINDOWS_CERTIFICATE_SHA1` and disables online timestamping; certificate files and private-key formats are Git-ignored. This development signature is not a substitute for a publicly trusted CA-issued certificate.

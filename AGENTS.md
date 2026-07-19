# Coding-agent instructions

Read `PROJECT_CHECKLIST.md`, `progress/CURRENT_STATUS.md`, `progress/VERIFICATION_LOG.md`, `README.md`, `ARCHITECTURE.md`, `SECURITY.md`, `DEVELOPMENT_PLAN.md`, and the authoritative guide (`Stepwise_Android_QBank_Extraction_Guide.docx`) before changing architecture.

- Preserve the legal and safety boundaries. Never add pinning bypasses, rooting, authentication bypasses, APK patching, or production imports.
- Never commit secrets, APKs, captures, session files, SQLite data, or real extracted content.
- Keep the renderer isolated from Node/system APIs; extend the typed preload contract rather than exposing a general bridge.
- Add tests for behavior changes, especially validation, checkpoint, redaction, path, and state-machine behavior.
- Run `corepack pnpm format`, `corepack pnpm lint`, `corepack pnpm typecheck`, and `corepack pnpm test` before declaring work complete. Run the UI test and build when relevant.
- Update documentation and `DEVELOPMENT_PLAN.md` as milestones change.
- Keep `PROJECT_CHECKLIST.md` and the files under `progress/` current after every substantial change so another agent can resume without conversation history.
- Prefer small coherent commits. Continue independently unless a genuinely missing authorization, target contract, or external credential blocks the work.

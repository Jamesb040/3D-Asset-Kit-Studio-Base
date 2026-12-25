# CLAUDE.md

Read **[AGENTS.md](./AGENTS.md)** and **[AGENT_RULES.md](./AGENT_RULES.md)** before making any changes.

- Never edit `src/core/` when authoring a new asset kit.
- Work strictly inside `src/kit/`.
- Define distinct placeholder `color` values in `src/kit/palette.ts` so exported UV atlases (Albedo, Color-ID, and Labeled Template) give image generators a clear colored base to edit.
- Detect your OS/shell first (Windows PowerShell vs Linux/macOS bash). Do NOT assume `&&` on Windows PowerShell 5.1 — run each command separately:
  - `npm run typecheck`
  - `npm run validate`
  - `npm run build`

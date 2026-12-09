## Agent notes

### Comment cleanup

Audit source comments with [/delete-comment](.agents/skills/delete-comment/SKILL.md). The `.githooks/pre-commit` hook installed by `pnpm install` runs `pnpm lint:comments`; run it manually when hooks are off.

### Issue tracker

GitHub Issues. Conventions: `docs/agents/issue-tracker.md`.

### Domain docs

Vocabulary and boundaries: `GLOSSARY.md`. Decisions: `docs/adr/`. Visual spec: `DESIGN.md`.
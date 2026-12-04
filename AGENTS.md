## Agent skills

### Comment cleanup

Use [/delete-comment](.agents/skills/delete-comment/SKILL.md) to audit source comments. Run `npm run lint:comments` before submitting changes. See the [baseline audit](docs/agents/comment-audit.md) for classifications, decisions and issues.

### Issue tracker

Issues are tracked in this repo's GitHub Issues. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the five canonical triage labels with their default names. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### UI rule: overflow menu only past three actions

When an item exposes ≤3 executable actions, do not fold them into an `ellipsis-horizontal`/`ellipsis-vertical` overflow menu. Either render the action controls directly or hide them by default and reveal on hover/focus of the target container. Only >3 actions may go into an overflow menu. Single-value pickers (e.g. sort options) are not action groups and keep their own trigger.

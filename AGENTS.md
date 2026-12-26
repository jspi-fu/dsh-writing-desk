## Domain docs

Vocabulary and boundaries: `GLOSSARY.md`. Product constraints: `PRODUCT.md`. Decisions and tradeoffs: `docs/adr/`. Visual spec: `DESIGN.md`. Writing skills: `dsh-plugin/skills/`. Single-context layout (`GLOSSARY.md` + `docs/adr/` at the repo root). See `docs/agents/domain.md`.

## UI

熟悉动作与平台实体优先用图标，不再重复可见文字；平台用真实 logo，通用稿用中性单色图标。纯图标控件必须有可访问名、tooltip、足够触达面积与键盘焦点；陌生语义、错误或阻断状态、当前上下文仍用文字。图标只用 `lucide-react` 或现有平台图标资源，不手搓。详见 ADR 0060 与 `DESIGN.md`。

## Issue tracker

Issues and specs live in this repo's GitHub Issues, using the `gh` CLI. See `docs/agents/issue-tracker.md`.

## Triage labels

Use the five canonical triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

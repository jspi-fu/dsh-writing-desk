<h1 align="center">Writing Desk</h1>

<p align="center"><b>An illustrated-writing workbench for DeepSeek Harness: capture an idea in one sentence, draft it in a writing session, then edit, schedule and dispatch it from your desk.</b></p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#what-it-is">What it is</a> ·
  <a href="#the-writing-session">The writing session</a> ·
  <a href="#the-four-pages">The four pages</a> ·
  <a href="#browser-extension">Browser extension</a> ·
  <a href="#development">Development</a> ·
  <a href="README.md">中文</a>
</p>

<p align="center">
  <img alt="DeepSeek Harness 0.4.x" src="https://img.shields.io/badge/DeepSeek%20Harness-0.4.x-111?style=flat-square">
  <a href="LICENSE"><img alt="GPL-3.0" src="https://img.shields.io/badge/GPL--3.0-open%20source-111?style=flat-square"></a>
  <a href="https://github.com/jspi-fu/dsh-writing-desk/stargazers"><img alt="Star" src="https://img.shields.io/github/stars/jspi-fu/dsh-writing-desk?style=flat-square&color=111&label=Star"></a>
</p>

<br>

## What it is

A page that lives in the right sidebar of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). It opens on an idea wall: one sentence makes one card, and cards on the same thread fold into a capsule. Drag a card or capsule into the chat beside it and the writing session drafts the piece in your voice. What comes back lands in the work editor — rendered as you type, with a preview of how it will look, autosaved; put it on the calendar, then copy the body or save a folder to publish.

Four pages: **Ideas · Content · Schedule · Styles**. The interface comes in Chinese and English, follows DeepSeek Harness's language by default, and can be pinned in the plugin settings; switch to English and pieces are written in English too. The web version opens in a mobile browser.

Built for **RedNote (Xiaohongshu), WeChat official accounts and Zhihu**, and other text-and-image platforms.

The writing happens in a DSH writing session: generation uses the model you configured in DeepSeek Harness, and your writing rules plus the craft method are served to the session as skills. The desk makes no model calls of its own — it keeps the data, the boards and the human checkpoints.

<br>

## Install

Requires DeepSeek Harness `>=0.4.0-alpha.1 <0.5.0-0`. The plugin depends only on official DSH packages and needs no other community plugin.

The plugin is **not published to npm or the plugin market yet**: `@jspi-fu/dsh-writing-desk` does not exist on the registry, and the `0.7.0` entry in `index.json` points at that unpublished package. For now, install from the source checkout.

From the repository root:

```bash
pnpm install && pnpm build

dsh plugin --profile desktop add link:/absolute/path/to/dsh-writing-desk/dsh-plugin
```

Use the `web` profile instead of `desktop` for the web version. Quit the desktop app fully before installing, then reload or restart as the installation result says. If `dsh` is not on your terminal's PATH, choose "Manage dsh command" in the desktop menu first.

The first run shows a minimal sample: one note, one file and one link on the wall, plus a capsule with two members; the file card is scheduled for 20:00 the next day, with three sample works and six platform voice presets. "Clear sample data" sits at the bottom of settings.

To uninstall, replace `add` with `remove @jspi-fu/dsh-writing-desk`. Your content stays in `~/.dsh/writing-desk/` and is not deleted with the plugin.

Once a release is published, `dsh plugin --profile desktop add @jspi-fu/dsh-writing-desk` and the plugin market index (`index.json`) become usable; the desk also checks npm for the latest version at most hourly and shows a badge in the header.

<br>

## The writing session

**Drag it in and go.** Drag an idea card or a capsule onto the dock below the chat input and a reference lands in the input — add one sentence of intent ("make it a RedNote note, keep it casual") and press Enter. No dragging? The black Produce pill on a card opens a writing session with the material as the same quote chip in the empty input, or use its caret menu for "Add to current session" and "Copy for AI".

**Task-driven creation.** The session chooses intent, writing, review, polishing, platform rewriting, visual or distillation from your request and the draft's current state. It asks only when key judgment or material is missing, never stopping at every stage; "check this" alone produces a report, while "finish" or "improve" may revise and review again. Image generation needs an explicit request; publishing and activating lasting rules remain your decisions.

**One work, multiple drafts.** A general draft can go to several targets, while platform-specific drafts remain inside the same work; CMS drafts are specific to each site. Each draft keeps its own title, body, cover, images and review. Changes to the general draft flag platform drafts for attention without overwriting your edits. Stale write-backs are blocked rather than silently replacing your edits.

**Switch drafts in one editor.** Open a work from Content and switch between the general draft and a platform draft, one at a time. Switching saves first; cover, review, preview and Continue writing all follow the selected draft. WeChat keeps its template reading preview; other platforms use a neutral body preview rather than an imitation of their backend.

**See what each target receives.** After you select targets, a platform draft is used when it exists, otherwise the general draft; you can also choose the general draft explicitly. Each target records its own result, retry and latest successful copy. A success on one target does not replace another target's content; there is no publication version archive.

**Rules grow with you.** The session proposes rules from how you edit its drafts; you turn them on in Styles, and from then on every piece follows them.

<br>

## The four pages

### Ideas

One sentence, one idea. Text, links, images, videos and files all become a card: a 16:9 cover, a two-line title, a site row — click anywhere to edit. One import dialog serves the Note / Link / File tabs; links read their title, description and cover automatically, and files accept any number, up to 250MB each.

Find it before you use it. Search and sort (newest / oldest / title) sit at the top; category chips (All / Notes / Files / Links) switch directly. Tags live in a small popover above the dock: single-select filtering, plus rename and delete.

A capsule is a set. Check a few cards to fold them into a capsule: a 2×2 cover stack with a count. Capsules can be multi-selected, dissolved and grow more members, but have no editor — they are just sets of ideas. The wall supports checkboxes, marquee selection, and batch "Add to current session" / "Start writing".

Bring old data over. Settings has "Migrate from media desk": preview the counts, then import ideas, schedules and media files in one click; angles and readers merge by name, and the whole migration can be undone.

### Content

Only Unpublished and Archived: a working list and a collection of works; platform drafts do not become separate works.

The editor renders as you type and switches between Edit and Preview, with phone and desktop widths; it offers layout templates and cover cropping per ratio. Changes autosave, and save state plus version conflicts show in the editor bar.

Switch between the general draft and a platform draft in the same work, one at a time; cover, review report, preview and Continue writing follow the selected draft.

Before publishing, select targets and the page shows which draft each target actually receives; results, retries and the latest successful copy are recorded per target.

### Schedule

One calendar, two things. A stamp for every day records your streak; ideas or whole capsules dragged onto a day get an in-app reminder when due; drag a scheduled card back to the tray to unschedule. The next scheduled item is always in the corner.

### Styles

Pick the voice for each platform. Deep story, rational argument, technical tutorial, news brief, community voice and image note — six platform voice cards covering 21 platforms; bindings are editable.

Or your own. Paste a few pieces you wrote (or their links) and the writing session distills them into a personal style card you can edit anytime.

Or learn from your works. Pick 1–6 works in Styles. The desk reads their writing sessions, successful target copies and current changes, using current drafts when no published copy exists. Multiple platform drafts still count as one work sample. Only candidate rules and style changes are proposed; you accept them before they take effect. Missing session material is identified explicitly.

The style body and the writing rules are themselves Markdown: confirm proposals in Styles, or edit the source files directly (under `~/.dsh/skills/writing-desk-voice/`, rules in `SKILL.md`, style cards in `styles/<id>.md`); the next writing session reads them.

<br>

## Browser extension

Install the [DSH Writing Assistant](browser-extension/) browser extension to capture web pages into the idea wall and to dispatch finished pieces from the desk to platform draft boxes.

The extension pairs with the desk automatically over Native Messaging: the plugin registers a local helper when DSH starts — no token, no pasting, no ports. The work editor sends a finished piece to 21 platforms' draft boxes in one click: WeChat, Zhihu, Juejin, Weibo, Bilibili, Douban, Baijiahao, Sohu, CSDN, SegmentFault, Yuque, Xueqiu, Woshipm, 51CTO, Imooc, OSChina, Cnblogs, Eastmoney, Aliyun Developer Community, SSPAI and Xiaohongshu; self-hosted sites include WordPress, Typecho and MetaWeblog. Most platforms use your own login state via their official Web APIs; Xiaohongshu uses page automation, and the extension re-uploads the body and images. Platforms have no unified publish API, so a piece counts as published only when you confirm it; Xiaohongshu is saved to the browser-local draft box and the extension never clicks Publish.

The extension panel has three tabs — Capture (whole page or selection into the idea wall; it captures even when DSH is closed and the item appears on the wall after DSH starts), Dispatch and Accounts — sharing one settings page. Capture and dispatch are the extension's whole job; it no longer syncs the current web page on its own.

Without the extension, copy the piece or save the folder as before: it defaults to `~/Documents/Writing Desk/` with the article, cover and figures inside.

<br>

## Does it cost money

The plugin is free and open source, with no keys bundled. Where a model is involved, it uses the account you configured in DeepSeek Harness.

| | What it uses | Notes |
| --- | --- | --- |
| **Writing** | The model you configured in DeepSeek Harness | Happens in the writing session, billed to your account |
| **Cover & figures** | Image tools available in DSH (e.g. subscription image tools) | Called only when you ask for images; without one the cover falls back to a type-only card and the body is unaffected |

<br>

## FAQ

<details>
<summary><b>Where is my data?</b></summary>
<br>

All on this machine in `~/.dsh/writing-desk/`, shared by the desktop and web versions. Styles and writing rules live in `~/.dsh/skills/writing-desk-voice/`. No cloud, no accounts.

</details>

<details>
<summary><b>Does it work without an image model?</b></summary>
<br>

Yes. The body and title work as usual and the cover becomes a type-only card. Once an image tool is available on the session side, covers and figures render too.

</details>

<details>
<summary><b>Is there a chat assistant in the desk?</b></summary>
<br>

Not in the desk itself. Writing happens in a DeepSeek Harness writing session — DSH's own chat, not a built-in assistant. The desk shuttles material, rules and drafts between the session and your boards; the writing is done by the model you configured in DSH.

</details>

<details>
<summary><b>Can it publish directly?</b></summary>
<br>

It reaches draft boxes, with the browser extension installed. Platforms have no unified publish API, so a piece counts as published only when you confirm it; see <a href="#browser-extension">Browser extension</a> for the platforms and how dispatch works.

</details>

<details>
<summary><b>Is this made by DeepSeek?</b></summary>
<br>

No, it is a community plugin. Pieces are generated by the model you configured in DeepSeek Harness, billed to your own account.

</details>

<br>

## Development

Iterate in the desktop app: quit it fully, install this package into the desktop profile as a `link:` with `dsh plugin --profile desktop add link:/absolute/path/to/dsh-writing-desk/dsh-plugin`, then relaunch. After editing `client/`, run `pnpm build` to rebuild `dist/client.js`; restart DeepSeek Harness after changing `src/`.

```bash
pnpm install && pnpm test      # Install the workspace and run deterministic tests
pnpm verify                    # Tests + typecheck + current-worktree policy checks
pnpm build                     # Bundle dsh-plugin/client/ → dist/client.js
pnpm watch                     # Rebuild client/ on change
pnpm --filter @jspi-fu/dsh-writing-desk test:gui   # Playwright GUI smoke test against a real web instance
pnpm --filter @jspi-fu/dsh-writing-desk test:gui:ego   # Same cases through ego-browser
pnpm index                     # Refresh index.json after a release
pnpm build:extension           # Build the DSH Writing Assistant extension
pnpm verify:install            # Verify install and the web version in a throwaway DSH_HOME
cd dsh-plugin && npm pack      # Build an installable tgz
```

`pnpm test` runs only the repository tests and every package test, with no Git-state dependency; `pnpm verify` adds the typecheck, comment checks and documentation checks as a local pre-commit pass. The GUI runners, their readiness checks and failure classes are documented in [ADR 0043](docs/adr/0043-gui-smoke-tests.md); `test:gui` starts a temporary DSH instance (about 30 seconds) and skips the whole group when `dsh` or a browser is missing. The complete test and commit boundary is in [ADR 0056](docs/adr/0056-test-and-commit-boundaries.md).

`pnpm verify:install` walks the install path users take: it installs the package with `file:` into a clean `DSH_HOME` under `.dsh-verify/` and boots the web version. The first `pnpm install` runs the root package's `prepare`, which attempts to point `core.hooksPath` at `.githooks/`; an existing hooksPath is left untouched and the warning says the hook will not run. `pre-commit` checks only comments and documentation in the staged snapshot, does not run tests, and can be skipped with `--no-verify`; use `pnpm verify` for the full local pass. Turn the hook off with `git config --unset core.hooksPath`.

`index.json` is the plugin index; `pnpm index` refreshes its version and release time from npm. Until this package is published, the index keeps the old entry written at its release time.

| Directory | Contents |
| --- | --- |
| `dsh-plugin/` | DSH plugin npm package (its package root): `src/` Host API, state machine, harness tools & skills, local storage, bridge mailboxes; `client/` UI; `skills/` the eight task skills and shared context; `native/` local helper and NM registrar; `dist/` bundle; `assets/` sample assets; `locale/` translations |
| `browser-extension/` | DSH Writing Assistant extension and local helper: web capture and draft dispatch (`browser-extension/packages/`) |
| `scripts/` | Repository-level comment audit, agent-facing documentation checks, plugin index and release verification |
| `docs/` | ADRs, site package spec and the logo archive; the root also holds `GLOSSARY.md`, `PRODUCT.md` and `DESIGN.md` |

See [ADR 0040](docs/adr/0040-monorepo-two-top-level-packages.md) for the layout decision. The extension is not part of the npm plugin package; `npm pack` inside `dsh-plugin/` ships the plugin itself plus the `native/` local helper. The extension hookup (Native Messaging auto-pairing) is documented in [ADR 0012](docs/adr/0012-bridge-native-messaging.md). The two packages version independently; both are GPL-3.0.

**Security:** every endpoint passes Host authentication; model output and fetched external content are field-filtered and length-capped, operations run through whitelists, and pasted links can never reach localhost or the internal network. Please report vulnerabilities privately via [Security Advisories](https://github.com/jspi-fu/dsh-writing-desk/security/advisories/new).

<br>

## Acknowledgments

This project drew on the following open-source projects during development; thanks to their authors:

- [Wechatsync](https://github.com/wechatsync/Wechatsync)
- [MultiPost-Extension](https://github.com/leaperone/MultiPost-Extension)

<p align="center"><sub>Copyright (c) 2026 aeson(烨笙总Yes) · <a href="LICENSE">GPL-3.0</a> · A community plugin, not affiliated with DeepSeek. DeepSeek Harness's name and marks belong to their owners.</sub></p>

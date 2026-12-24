# Self-evolve

`dsh-self-evolve` is an independent Host-only plugin for DeepSeek Harness (0.3.x). It turns verified, reusable
workflows from finished turns into `evolve-*` skills and keeps the skill library small over time.

It has **no dependency on other plugins** (not on `@a9i5k4/dsh-auto-memory`, Hindsight, or project-memory).

## What it does

- `self_evolve_skill` tool — create / patch / edit (full SKILL.md rewrite) / add or remove support files / archive / pin / unpin its own skills under
  `<DSH_HOME>/skills/evolve-<name>/SKILL.md` (only names starting with `evolve-`, only directories it created and
  registered). Batch operations for one skill are atomic, with backups in `<DSH_HOME>/self-evolve/backups/` and an
  append-only audit ledger.
- Read-before-write — patching or deleting an existing skill requires the agent to have loaded it via the native
  `skill` tool in the same session.
- Post-turn review — after a finished root-agent turn with at least `review.minToolCalls` tool calls, an asynchronous
  review child is started (budgeted per session and per day) that may create or patch one skill. Its tools are
  restricted to `skill` + `self_evolve_skill`. It never modifies the main conversation.
- Curator — owned skills unused for 14 days become `stale`; unused for 30 days are archived (moved out of the skill
  tree, never deleted). Pinned skills are exempt.
- Routing — relies on DSH's native skill catalog + model selection; adds a fixed short routing line via
  `systemPrompt.section` (no keyword auto-injection of skill bodies).

## Install

Requirements: DSH **0.3.0-rc.4 or newer 0.3.x, or 0.4.0-alpha.1 or newer 0.4.x** (`engines.dsh: ^0.3.0-rc.4 || ^0.4.0-alpha.1`). Verified on DSH 0.3.0-rc.4 and 0.4.0-alpha.1.

- **Local development link**: from `E:\myspaces\dsh-self-evolve`, use **Plugins → Add plugin** or `plugin_manager install_bundle` with this directory as the target. That records `link:E:/myspaces/dsh-self-evolve` and is valid on this machine only.
- **Other hosts**: install the packed tarball `dist/hihihoha-dsh-self-evolve-0.1.0.tgz` (**Plugins → Add plugin** with the `.tgz`, or `dsh plugin --profile <profile> add <path>/hihihoha-dsh-self-evolve-0.1.0.tgz`), or a Git repo spec. See [docs/PUBLISHING.md](docs/PUBLISHING.md) for git/npm publishing steps, the npm name collision note (`dsh-self-evolve` on npm is another author's package), display metadata for **Plugins → Installed**, and a checklist.

After install or recompose, Plugins → Installed lists the bundle with the locale `meta.title` ("Self-evolve" / "自进化技能"), description, icon and `docs/DETAIL.md`.

## Configuration

All fields are optional; defaults are in `src/config.js`:

| key | default | meaning |
|---|---|---|
| `enabled` | `true` | master switch |
| `review.enabled` | `true` | post-turn automatic review; set `false` to stop all LLM cost |
| `review.minToolCalls` | `4` | only turns with at least this many tool calls trigger a review |
| `review.minTurnsBetweenReviews` | `3` | cooldown in turns |
| `review.maxPerSession` / `review.maxPerDay` | `4` / `20` | budgets |
| `review.timeoutMs` / `review.maxInputChars` | `180000` / `60000` | review child timeout and snapshot cap |
| `review.provider` | `spawn` | subagent provider; falls back to `fork` |
| `review.childPreset` | `standard` | preset mounted by the review child on `spawn` (direct `skill` + `self_evolve_skill` tools); falls back to the parent's preset if unavailable; `''` disables |
| `curator.staleAfterDays` / `archiveAfterDays` | `14` / `30` | inactivity lifecycle (pinned exempt) |
| `limits.allowScripts` | `false` | allow supporting files under `scripts/` |
| `routing.guidance` | `true` | fixed <= 220 char routing hint in the system prompt |
| `autoMemory.mode` | `own` | `own` (independent) or `delegate` (if `memory_procedure` tool exists, the review child uses it instead of writing own skills) |
| `skillsRoot` / `stateDir` | `<DSH_HOME>/skills` / `<DSH_HOME>/self-evolve` | override for tests/advanced use only |

State files: `registry.json`, `ledger.jsonl`, `reviews.jsonl`, `state.json`, `backups/`, `archive/`.

## Pin / restore (v0.1)

No slash commands yet. `self_evolve_skill` accepts `pin` / `unpin` actions (recorded in the ledger), or edit
`<DSH_HOME>/self-evolve/registry.json` and set `"pinned": true` on an `evolve-*` entry to
protect it from curator and model deletes. Archived skills keep their `archivePath`; move the directory back to
`<DSH_HOME>/skills/<name>` and set `state` back to `active` to restore manually (a `/evolve` command is planned).

## Known limitations (v0.1)

- `routing.hints` is accepted in config but **not implemented** yet (reserved for a later experiment; default off).
- Reviews begun before a turn ends mid-flight can miss events (the session event buffer starts when the plugin loads).
- Subagent sessions do not trigger reviews; their `skill` loads are counted for usage unless they are the reviewer.
- External subagent backends (Codex / Claude Code / ACP) do not see DSH skills.
- Tool writes are synchronous local file operations; `/evolve` commands and LLM consolidation are out of scope.

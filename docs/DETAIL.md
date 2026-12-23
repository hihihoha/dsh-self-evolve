# Self-evolve details

`dsh-self-evolve` is an independent Host-only plugin. It does not depend on any memory plugin.

## How skills are stored

Owned skills live at `<DSH_HOME>/skills/evolve-<slug>/SKILL.md` with optional support files under
`references/`, `templates/`, `assets/` (and `scripts/` only when `limits.allowScripts` is true). Every owned
`SKILL.md` ends with a marker comment `<!-- managed-by: dsh-self-evolve; id: <name>; rev: <n> -->` and the
directory must be registered in `<DSH_HOME>/self-evolve/registry.json`. The plugin refuses to touch directories
that are not its own (including `mem-skill-*`, bundled and user-written skills).

## Tool: `self_evolve_skill`

`operations` is a non-empty array applied atomically to ONE skill:

- `create` — requires `name` (`evolve-` prefix) and `content` (full SKILL.md text with YAML frontmatter `name` and
  `description`). Frontmatter `name` must equal `name`; `description` is required and at most 500 characters;
  `disable-model-invocation: true` / `model-invocable: false` are rejected.
- `patch` — `old_string` (+ `new_string`, optional `replace_all`, optional `file_path`); a unique match is required
  unless `replace_all` is true. Patching SKILL.md re-validates the frontmatter.
- `edit` — replaces the whole SKILL.md with `content` (validated like `create`; rev increments, marker rewritten,
  previous file backed up).
- `write_file` — `file_path` under allowed support directories and `file_content`.
- `remove_file` — `file_path`.
- `delete` — archives the skill directory into `<DSH_HOME>/self-evolve/archive/` (refused when pinned).
- `pin` / `unpin` — toggles the owned skill's `pinned` flag (curator and delete skip pinned skills); recorded in
  the ledger.

Read-before-write: before `patch` / `edit`, before overwriting an existing support file, before `remove_file` or `delete`
of an existing skill, the calling agent's session must have produced a successful `skill` tool call for that skill
name (observed passively from session `tool/call` events). New skills and new support files need no prior read.

Any failure rolls the whole batch back (files, registry) and appends a `rolled_back` ledger entry.

## Post-turn review

Root-agent turns that finish with at least `review.minToolCalls` tool calls and respect the cooldown/session/daily
budgets start one review child via `ctx.subagents.startActivation({ provider: 'spawn', label: 'self-evolve-review',
delivery: 'caller' })`. The child receives a compact, redacted snapshot of the turn. Its tool calls are restricted
by a `tools/pre-execute` guard to the native `skill` tool and `self_evolve_skill` (or `memory_procedure` /
`memory_procedure_list` in `autoMemory.mode: "delegate"`). Ordinary subagents are denied `self_evolve_skill`.
Review results are recorded in `reviews.jsonl`; nothing is injected back into the main session.

Prompt rules: only verified, reusable, class-level workflows; prefer patching a skill loaded this session, then an
existing evolve-* umbrella, then adding a reference, then creating a new `evolve-<class>` umbrella. Unresolved
failures must never be recorded as reliable workflows. If nothing qualifies the child answers "Nothing to save.".

## Lifecycle

Curator checks owned, unpinned skills at startup (+5s) and every `curator.sweepIntervalHours`. A skill unused for
`staleAfterDays` becomes `stale`; unused for `archiveAfterDays` is moved to `archive/`. Loading it again through
the `skill` tool resets its usage (and marks it active).

## Routing

DSH publishes the skill catalog (name + description) to every Agent in the scope; models choose relevant skills
and load them with `skill`. A fixed one-line guidance is added to the system prompt (`routing.guidance`).
Descriptions should be written as `Use when <situation / synonyms / tool names>. <behavior>.` — DSH does not
render `whenToUse` in its catalog, so trigger phrases belong in `description`.

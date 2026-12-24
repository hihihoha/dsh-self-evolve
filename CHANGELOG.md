# Changelog

## 0.1.1 — 2026-12-24

- **DSH 0.4.0-alpha.1 compatibility**: `engines.dsh` is now `^0.3.0-rc.4 || ^0.4.0-alpha.1` (was `^0.3.0-rc.4`, which the 0.4.0-alpha.1 plugin manager rejected with `incompatible-version`). No runtime code change was required; the only relevant 0.4 upgrade guide item (subagent results: read `stopReason` before `result.output`, no `outputSchema`) was already satisfied.
- Verified on DSH 0.4.0-alpha.1: bundle activates, `self_evolve_skill` executes a batch (`pin` + `unpin`), and `skill` loading is observed by the `session/event` telemetry (registry `useCount` increments).
- 0.3.x support is retained (`^0.3.0-rc.4`); 0.3.0-rc.4 behavior is unchanged from 0.1.0.

## 0.1.0 — 2026-12-23

- Initial public release: `self_evolve_skill` (create / patch / edit / write_file / remove_file / delete / pin / unpin), read-before-write, backups/rollback/audit ledger, post-turn review child with tool whitelist guard and budgets, curator (14d stale / 30d archive), static routing guidance, locale/icon/detail metadata.

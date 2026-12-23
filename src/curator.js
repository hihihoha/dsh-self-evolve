const DAY_MS = 86400000

/** Deterministic inactivity lifecycle for owned skills: active -> stale -> archived. Never deletes. */
export class Curator {
  constructor({ store, config, logger = console, now = () => Date.now() }) {
    this.store = store
    this.config = config
    this.logger = logger
    this.now = now
  }

  run(now = this.now()) {
    if (!this.config.curator?.enabled) return { checked: 0, stale: 0, archived: 0 }
    const { staleAfterDays, archiveAfterDays } = this.config.curator
    let checked = 0, stale = 0, archived = 0
    for (const entry of this.store.list()) {
      if (!entry || entry.owner !== 'dsh-self-evolve') continue
      if (entry.state !== 'active' && entry.state !== 'stale') continue
      if (entry.pinned) continue
      checked += 1
      const last = Date.parse(entry.lastUsedAt || entry.updatedAt || entry.createdAt || 0) || 0
      const ageDays = (now - last) / DAY_MS
      try {
        if (ageDays >= archiveAfterDays) {
          const r = this.store.archiveSkill(entry.name, `inactive ${Math.floor(ageDays)}d`)
          if (r.archived) archived += 1
        } else if (ageDays >= staleAfterDays && entry.state === 'active') {
          this.store.setSkillState(entry.name, 'stale')
          stale += 1
        }
      } catch (e) {
        this.logger?.warn?.(`[self-evolve] curator failed for ${entry.name}: ${e?.message || e}`)
      }
    }
    return { checked, stale, archived }
  }

  start(ctx) {
    if (!this.config.curator?.enabled) return
    const hours = Number(this.config.curator.sweepIntervalHours) || 24
    const first = setTimeout(() => { try { this.run() } catch {} }, 5000)
    const tick = setInterval(() => { try { this.run() } catch {} }, Math.max(1, hours) * 3600000)
    first.unref?.()
    tick.unref?.()
    const dispose = () => { clearTimeout(first); clearInterval(tick) }
    if (typeof ctx?.effect === 'function') ctx.effect(() => dispose)
    else this._dispose = dispose
  }
}

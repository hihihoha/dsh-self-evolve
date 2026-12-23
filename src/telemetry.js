import { sessionIdOf } from './util.js'

/**
 * Passive observer: turns DSH session `tool/call` events for the `skill` tool into
 *  - per-session read sets (read-before-write), and
 *  - usage counters for our own evolve-* skills (curator input).
 */
export class UsageTracker {
  constructor({ store, config, logger = console, now = () => Date.now() }) {
    this.store = store
    this.config = config
    this.logger = logger
    this.now = now
    this.reads = new Map() // sessionId -> Set(skillName)
    this.counted = new Set() // `${sessionId}::${skillName}` (per-session dedupe)
    this.isReviewChild = () => false
  }

  _setFor(sessionId) {
    let set = this.reads.get(sessionId)
    if (!set) { set = new Set(); this.reads.set(sessionId, set) }
    return set
  }

  hasRead(sessionId, name) {
    return this._setFor(sessionId).has(name)
  }

  dropSession(sessionId) {
    this.reads.delete(sessionId)
    if (this.counted.size === 0) return
    const prefix = `${sessionId}::`
    for (const key of [...this.counted]) if (key.startsWith(prefix)) this.counted.delete(key)
  }

  markRead(sessionId, name) {
    if (typeof name !== 'string' || !name) return
    this._setFor(sessionId).add(name)
  }

  onSessionEvent(session, event) {
    if (!event || event.type !== 'tool/call') return
    const data = event.data || {}
    if (data.name !== 'skill') return
    let args = data.arguments
    if (typeof args === 'string') { try { args = JSON.parse(args) } catch { args = null } }
    const name = args && typeof args.name === 'string' ? args.name : undefined
    if (!name) return
    const sid = sessionIdOf(session)
    if (!sid) return
    // Any agent (root or subagent, including the reviewer) reading a skill satisfies read-before-write.
    this.markRead(sid, name)
    if (!this.config.telemetry?.enabled) return
    if (this.isReviewChild(sid)) return
    if (!this.store.isOwned(name)) return
    const entry = this.store.getSkill(name)
    if (!entry || entry.state === 'archived') return
    const key = `${sid}::${name}`
    if (this.counted.has(key)) return
    this.counted.add(key)
    if (this.counted.size > 5000) {
      // bounded memory: drop the oldest half (set preserves insertion order)
      const keys = [...this.counted]
      this.counted = new Set(keys.slice(Math.floor(keys.length / 2)))
    }
    this.store.recordUsage(name, this.now())
  }
}

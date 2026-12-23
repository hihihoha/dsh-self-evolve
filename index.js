import { defaultConfig } from './src/config.js'
import { SkillStore } from './src/store.js'
import { createSkillTool } from './src/skill-tool.js'
import { UsageTracker } from './src/telemetry.js'
import { ReviewManager } from './src/review.js'
import { Curator } from './src/curator.js'
import { ROUTING_GUIDANCE } from './src/routing.js'
import { agentSessionId, sessionIdOf } from './src/util.js'

export const name = 'self-evolve'
export const inject = ['tools', 'agents', 'systemPrompt']

function getSubagents(ctx) {
  try {
    const viaGet = typeof ctx.get === 'function' ? ctx.get('subagents') : undefined
    if (viaGet) return viaGet
  } catch {}
  try { return ctx.subagents } catch { return undefined }
}

function isRootAgent(ctx, agent) {
  if (!agent) return true
  const sub = getSubagents(ctx)
  if (!sub || typeof sub.rootOf !== 'function') return true
  try {
    const root = sub.rootOf(agent)
    return !root || root === agent || root.id === agent.id
  } catch {
    return true
  }
}

/**
 * dsh-self-evolve Host plugin.
 * Zero third-party plugin dependencies: only DSH core services/events.
 */
export function apply(ctx, rawConfig = {}) {
  const config = defaultConfig(rawConfig)
  if (!config.enabled) return
  const logger = console

  let store
  try {
    store = new SkillStore({ config, logger })
  } catch (e) {
    logger.error('[self-evolve] store init failed:', e?.message || e)
    return
  }
  const telemetry = new UsageTracker({ store, config, logger })
  const review = new ReviewManager({ ctx, config, store, telemetry, logger })
  const curator = new Curator({ store, config, logger })
  telemetry.isReviewChild = (sid) => review.reviewChildIds.has(sid)

  ctx.on('session/event', (session, event) => {
    try { telemetry.onSessionEvent(session, event) } catch (e) { logger.warn?.('[self-evolve] telemetry error:', e?.message || e) }
    try { review.onSessionEvent(session, event) } catch (e) { logger.warn?.('[self-evolve] review observer error:', e?.message || e) }
  })

  // Write policy: the review child may only use its whitelist; ordinary subagents may not write skills.
  ctx.on('tools/pre-execute', (exec, next) => {
    try {
      const sid = agentSessionId(exec?.agent)
      if (sid && review.reviewChildIds.has(sid)) {
        if (!review.allowedTools.includes(exec.name)) {
          return { kind: 'deny', reason: `self-evolve review child may only use: ${review.allowedTools.join(', ')}` }
        }
      } else if (exec?.name === 'self_evolve_skill' && sid && !isRootAgent(ctx, exec.agent)) {
        return { kind: 'deny', reason: 'self_evolve_skill is reserved for the root agent or the self-evolve reviewer in this version' }
      }
    } catch {}
    return next()
  })

  ctx.on('session/disposed', (session) => {
    try {
      const sid = sessionIdOf(session)
      if (!sid) return
      telemetry.dropSession(sid)
      review.dropSession(sid)
    } catch {}
  })

  ctx.effect(() => {
    try {
      return ctx.tools.register(createSkillTool({ store, telemetry }))
    } catch (e) {
      logger.error('[self-evolve] tool registration failed:', e?.message || e)
      return () => {}
    }
  })

  if (config.routing?.guidance) {
    try {
      ctx.effect(() => ctx.systemPrompt.section({ name: 'self-evolve-routing', order: 640, text: ROUTING_GUIDANCE }))
    } catch (e) {
      logger.warn?.('[self-evolve] routing guidance registration skipped:', e?.message || e)
    }
  }

  try { curator.start(ctx) } catch (e) { logger.warn?.('[self-evolve] curator start failed:', e?.message || e) }
  ctx.effect(() => () => review.dispose())
}

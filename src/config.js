import os from 'node:os'
import path from 'node:path'

/** Resolve the DSH home exactly the way a stock install does (env override or ~/.dsh). */
export function resolveDshHome(env = process.env) {
  return env.DSH_HOME && String(env.DSH_HOME).trim() ? String(env.DSH_HOME) : path.join(os.homedir(), '.dsh')
}

export function defaultConfig(raw = {}, { env = process.env } = {}) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const home = resolveDshHome(env)
  const limits = {
    maxSkillBytes: 16384,
    maxFileBytes: 65536,
    maxTotalBytesPerSkill: 262144,
    maxFilesPerSkill: 20,
    allowScripts: false,
    ...(r.limits && typeof r.limits === 'object' ? r.limits : {}),
  }
  const review = {
    enabled: true,
    minToolCalls: 4,
    minTurnsBetweenReviews: 3,
    maxPerSession: 4,
    maxPerDay: 20,
    timeoutMs: 180000,
    maxInputChars: 60000,
    toolCallsCap: 12,
    provider: 'spawn',
    childPreset: 'standard',
    ...(r.review && typeof r.review === 'object' ? r.review : {}),
  }
  const curator = {
    enabled: true,
    sweepIntervalHours: 24,
    staleAfterDays: 14,
    archiveAfterDays: 30,
    ...(r.curator && typeof r.curator === 'object' ? r.curator : {}),
  }
  const routingRaw = r.routing && typeof r.routing === 'object' ? r.routing : {}
  const hintsRaw = routingRaw.hints && typeof routingRaw.hints === 'object' ? routingRaw.hints : {}
  const routing = {
    guidance: routingRaw.guidance !== false,
    hints: {
      enabled: hintsRaw.enabled === true,
      maxPerTurn: Number.isFinite(hintsRaw.maxPerTurn) ? hintsRaw.maxPerTurn : 1,
      cooldownSteps: Number.isFinite(hintsRaw.cooldownSteps) ? hintsRaw.cooldownSteps : 6,
    },
  }
  const autoMemoryRaw = r.autoMemory && typeof r.autoMemory === 'object' ? r.autoMemory : {}
  const autoMemory = { mode: autoMemoryRaw.mode === 'delegate' ? 'delegate' : 'own' }
  const telemetryRaw = r.telemetry && typeof r.telemetry === 'object' ? r.telemetry : {}
  return {
    enabled: r.enabled !== false,
    skillsRoot: typeof r.skillsRoot === 'string' && r.skillsRoot ? r.skillsRoot : path.join(home, 'skills'),
    stateDir: typeof r.stateDir === 'string' && r.stateDir ? r.stateDir : path.join(home, 'self-evolve'),
    limits,
    review,
    curator,
    routing,
    autoMemory,
    telemetry: { enabled: telemetryRaw.enabled !== false },
  }
}

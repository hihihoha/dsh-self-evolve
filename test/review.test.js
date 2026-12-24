import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { defaultConfig } from '../src/config.js'
import { SkillStore } from '../src/store.js'
import { UsageTracker } from '../src/telemetry.js'
import { buildSnapshot, ReviewManager, REVIEW_PROMPT } from '../src/review.js'
import { createSkillTool } from '../src/skill-tool.js'

const GOOD = (name) => `---
name: ${name}
description: Use when the user needs to recover a foo bar; restores the lost state step by step.
---

# Foo bar recovery

## Steps
1. Run the recovery.
`

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'self-evolve-review-'))
  const config = defaultConfig({ skillsRoot: path.join(home, 'skills'), stateDir: path.join(home, 'self-evolve'), review: { minToolCalls: 2, minTurnsBetweenReviews: 1, maxPerSession: 2, maxPerDay: 10, timeoutMs: 5000 } })
  const store = new SkillStore({ config, now: () => Date.parse('2026-01-01T00:00:00Z') })
  return { home, config, store }
}

test('buildSnapshot renders user/assistant/tool events, skips plugin sources, truncates and redacts', () => {
  const events = [
    { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'please fix token=supersecretvalue' }] } },
    { type: 'user/message', data: { source: { kind: 'plugin:auto-memory' }, content: [{ type: 'text', text: 'MEMORY BLOCK' }] } },
    { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'I fixed the thing.' }] } } },
    { type: 'tool/call', data: { name: 'skill', arguments: '{"name":"evolve-foo"}' } },
    { type: 'tool/result', data: { content: [{ type: 'text', text: 'loaded' }] } },
  ]
  const s = buildSnapshot(events, 100000)
  assert.match(s, /USER:\nplease fix/)
  assert.ok(!s.includes('MEMORY BLOCK'))
  assert.match(s, /ASSISTANT:\nI fixed the thing\./)
  assert.match(s, /TOOL_CALL skill: \{"name":"evolve-foo"\}/)
  assert.match(s, /TOOL_RESULT: loaded/)
  assert.ok(!s.includes('supersecretvalue'))
  const truncated = buildSnapshot(events, 50)
  assert.match(truncated, /snapshot truncated/)
})

test('review: triggers after minToolCalls, calls subagents.startActivation, guards child tools, budgets + no subagent reviews', async () => {
  const { config, store } = setup()
  let started = 0
  const activations = []
  const fakeSubagents = {
    rootOf: (agent) => agent.root || agent,
    startActivation: async (spec) => {
      started += 1
      const childId = `child-${started}`
      activations.push({ spec, childId })
      return { childId, result: Promise.resolve({ output: [{ type: 'text', text: 'Nothing to save.' }], stopReason: 'completed' }) }
    },
  }
  const rootAgent = { id: 'sess-root', session: { id: 'sess-root' } }
  const fakeCtx = {
    get: (n) => (n === 'subagents' ? fakeSubagents : undefined),
    subagents: fakeSubagents,
    agents: { get: (id) => (id === 'sess-root' ? rootAgent : undefined) },
    tools: { get: () => undefined },
  }
  const telemetry = new UsageTracker({ store, config })
  const review = new ReviewManager({ ctx: fakeCtx, config, store, telemetry })
  telemetry.isReviewChild = (sid) => review.reviewChildIds.has(sid)

  const session = { id: 'sess-root' }
  const emit = (type, data = {}) => review.onSessionEvent(session, { type, data })
  emit('turn/start', { turn: 1 })
  emit('user/message', { source: { kind: 'user' }, content: [{ type: 'text', text: 'fix it' }] })
  emit('tool/call', { name: 'skill', arguments: '{"name":"evolve-x"}' })
  emit('assistant/message', { message: { content: [{ type: 'text', text: 'done' }] } })
  emit('turn/end', { turn: 1 })
  await new Promise(r => setTimeout(r, 30))
  assert.equal(started, 0, 'one tool call < minToolCalls=2 should not trigger')

  emit('tool/call', { name: 'patch', arguments: '{}' })
  emit('tool/call', { name: 'patch', arguments: '{}' })
  emit('assistant/message', { message: { content: [{ type: 'text', text: 'done2' }] } })
  emit('turn/end', { turn: 1 })
  await new Promise(r => setTimeout(r, 50))
  assert.equal(started, 1)
  assert.equal(activations[0].spec.provider, 'spawn')
  assert.equal(activations[0].spec.agentPreset, 'standard')
  assert.equal(activations[0].spec.label, 'self-evolve-review')
  assert.equal(activations[0].spec.delivery, 'caller')
  assert.match(activations[0].spec.prompt[0].text, /Nothing to save/)
  assert.equal(review.allowedTools.includes('self_evolve_skill'), true)
  assert.deepEqual(review.allowedTools, ['skill', 'self_evolve_skill'])

  // subagent sessions are not reviewed
  const subSession = { id: 'child-xyz' }
  review.onSessionEvent(subSession, { type: 'turn/start', data: { turn: 1 } })
  review.onSessionEvent(subSession, { type: 'tool/call', data: { name: 'x' } })
  review.onSessionEvent(subSession, { type: 'tool/call', data: { name: 'y' } })
  review.onSessionEvent(subSession, { type: 'turn/end', data: { turn: 1 } })
  await new Promise(r => setTimeout(r, 30))
  assert.equal(started, 1, 'no agent for subSession => no review')
})

test('tool: read-before-write via telemetry session events; create then skill call then patch works', async () => {
  const { config, store } = setup()
  const telemetry = new UsageTracker({ store, config })
  const tool = createSkillTool({ store, telemetry })
  const agent = { id: 'agent-1', session: { id: 'agent-session-1' } }
  const exec = { agent }
  // create
  let out = JSON.parse(await tool.execute({ operations: [{ action: 'create', name: 'evolve-foo', content: GOOD('evolve-foo') }] }, exec))
  assert.equal(out.ok, true)
  // patch without reading: refused
  out = JSON.parse(await tool.execute({ operations: [{ action: 'patch', name: 'evolve-foo', old_string: '## Steps', new_string: '## Steps2' }] }, exec))
  assert.equal(out.ok, false)
  assert.match(out.error, /read-before-write/)
  // simulate native `skill` tool call event in the same session
  telemetry.onSessionEvent({ id: 'agent-session-1' }, { type: 'tool/call', data: { name: 'skill', arguments: '{"name":"evolve-foo"}' } })
  assert.equal(telemetry.hasRead('agent-session-1', 'evolve-foo'), true)
  out = JSON.parse(await tool.execute({ operations: [{ action: 'patch', name: 'evolve-foo', old_string: '## Steps', new_string: '## Steps2' }] }, exec))
  assert.equal(out.ok, true)
  assert.equal(store.getSkill('evolve-foo').useCount, 1)
  assert.equal(store.getSkill('evolve-foo').lastUsedAt !== null, true)
})

test('index apply wires the plugin with a fake ctx and disposes cleanly', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'self-evolve-idx-'))
  process.env.DSH_HOME = home
  const { apply } = await import('../index.js')
  const registered = []
  const listeners = []
  const sections = []
  const effects = []
  const fakeCtx = {
    on: (name, fn) => { listeners.push({ name, fn }); return () => {} },
    effect: (fn) => { const d = fn(); if (typeof d === 'function') effects.push(d); return () => {} },
    tools: { register: (t) => { registered.push(t); return () => {} }, get: () => undefined },
    systemPrompt: { section: (s) => { sections.push(s); return () => {} } },
    agents: { get: () => undefined },
    get: () => undefined,
  }
  apply(fakeCtx, { review: { enabled: false }, curator: { enabled: false } })
  assert.equal(registered.length, 1)
  assert.equal(registered[0].name, 'self_evolve_skill')
  assert.equal(sections.length, 1)
  assert.ok(sections[0].text.includes('evolve-*'))
  const guard = listeners.find(l => l.name === 'tools/pre-execute').fn
  let nextCalled = false
  const d = await guard({ name: 'bash', agent: { id: 'x', session: { id: 'x' } } }, () => { nextCalled = true; return Promise.resolve({ kind: 'allow' }) })
  assert.equal(nextCalled, true)
  for (const d2 of effects) d2()
  delete process.env.DSH_HOME
})

test('review childPreset: spawn requests the standard preset and falls back to the inherited preset when it is rejected', async () => {
  const { config, store } = setup()
  config.review.minTurnsBetweenReviews = 1
  const calls = []
  const fakeSubagents = {
    rootOf: (agent) => agent.root || agent,
    startActivation: async (spec) => {
      calls.push({ ...spec })
      if (spec.agentPreset) throw new Error('unknown preset')
      return { childId: `c-${calls.length}`, result: Promise.resolve({ output: [{ type: 'text', text: 'ok' }], stopReason: 'completed' }) }
    },
  }
  const rootAgent = { id: 'sess-root', session: { id: 'sess-root' } }
  const fakeCtx = {
    get: (n) => (n === 'subagents' ? fakeSubagents : undefined),
    subagents: fakeSubagents,
    agents: { get: (id) => (id === 'sess-root' ? rootAgent : undefined) },
    tools: { get: () => undefined },
  }
  const telemetry = new UsageTracker({ store, config })
  const review = new ReviewManager({ ctx: fakeCtx, config, store, telemetry })
  telemetry.isReviewChild = (sid) => review.reviewChildIds.has(sid)
  const session = { id: 'sess-root' }
  review.onSessionEvent(session, { type: 'turn/start', data: { turn: 1 } })
  for (let i = 0; i < 4; i++) review.onSessionEvent(session, { type: 'tool/call', data: { name: 'x', arguments: '{}' } })
  review.onSessionEvent(session, { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'done' }] } } })
  review.onSessionEvent(session, { type: 'turn/end', data: { turn: 1 } })
  await new Promise(r => setTimeout(r, 80))
  assert.ok(calls.length >= 2)
  assert.equal(calls[0].agentPreset, 'standard')
  assert.equal(calls[0].provider, 'spawn')
  assert.equal(calls[1].agentPreset, undefined)
  assert.equal(calls[1].provider, 'spawn')
  const lines = fs.readFileSync(path.join(config.stateDir, 'reviews.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l))
  const last = lines[lines.length - 1]
  assert.equal(last.outcome, 'ran')
})

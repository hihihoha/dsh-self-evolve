import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { defaultConfig } from '../src/config.js'
import { SkillStore } from '../src/store.js'
import { Curator } from '../src/curator.js'
import { withMarker } from '../src/validate.js'

const GOOD = (name) => `---
name: ${name}
description: Use when the user needs to recover a foo bar; restores the lost state step by step.
---

# Foo bar recovery

## Steps
1. Run the recovery.
`

function makeStore(overrides = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'self-evolve-test-'))
  const config = defaultConfig({ skillsRoot: path.join(home, 'skills'), stateDir: path.join(home, 'self-evolve'), ...overrides })
  let clock = Date.parse('2026-01-01T00:00:00Z')
  const now = () => clock
  const store = new SkillStore({ config, now })
  return { home, config, store, now, setClock: (v) => { clock = v } }
}

test('create writes SKILL.md with marker, registry, ledger; new skill needs no read', () => {
  const { config, store } = makeStore()
  const r = store.applyOperations({ operations: [{ action: 'create', name: 'evolve-foo', content: GOOD('evolve-foo') }], actor: 'model', sessionId: 's1', hasRead: () => false })
  assert.equal(r.ok, true)
  const file = path.join(config.skillsRoot, 'evolve-foo', 'SKILL.md')
  assert.ok(fs.existsSync(file))
  assert.match(fs.readFileSync(file, 'utf8'), /managed-by: dsh-self-evolve; id: evolve-foo; rev: 1/)
  assert.equal(store.getSkill('evolve-foo').state, 'active')
  assert.ok(fs.readFileSync(path.join(config.stateDir, 'ledger.jsonl'), 'utf8').includes('"action":"create"'))
  // duplicate create refused
  assert.throws(() => store.applyOperations({ operations: [{ action: 'create', name: 'evolve-foo', content: GOOD('evolve-foo') }], actor: 'model', hasRead: () => true }), /already exists/)
})

test('read-before-write is enforced for patch, and patch works after read', () => {
  const { store } = makeStore()
  store.applyOperations({ operations: [{ action: 'create', name: 'evolve-foo', content: GOOD('evolve-foo') }], actor: 'model', hasRead: () => false })
  assert.throws(() => store.applyOperations({
    operations: [{ action: 'patch', name: 'evolve-foo', old_string: '## Steps', new_string: '## Steps (updated)' }],
    actor: 'model', hasRead: () => false,
  }), /read-before-write/)
  const r = store.applyOperations({
    operations: [{ action: 'patch', name: 'evolve-foo', old_string: '## Steps', new_string: '## Steps (updated)' }],
    actor: 'model', hasRead: () => true,
  })
  assert.equal(r.ok, true)
  assert.equal(r.results[0].rev, 2)
  assert.match(fs.readFileSync(path.join(store.skillDir('evolve-foo'), 'SKILL.md'), 'utf8'), /## Steps \(updated\)/)
})

test('support files: write, patch, remove; traversal and scripts refused', () => {
  const { store } = makeStore()
  store.applyOperations({ operations: [{ action: 'create', name: 'evolve-foo', content: GOOD('evolve-foo') }], actor: 'model', hasRead: () => true })
  store.applyOperations({ operations: [{ action: 'write_file', name: 'evolve-foo', file_path: 'references/api.md', file_content: '# api\n' }], actor: 'model', hasRead: () => true })
  assert.ok(fs.existsSync(path.join(store.skillDir('evolve-foo'), 'references', 'api.md')))
  assert.throws(() => store.applyOperations({ operations: [{ action: 'write_file', name: 'evolve-foo', file_path: '../x.md', file_content: 'x' }], actor: 'model', hasRead: () => true }), /invalid|must/)
  assert.throws(() => store.applyOperations({ operations: [{ action: 'write_file', name: 'evolve-foo', file_path: 'scripts/a.sh', file_content: 'x' }], actor: 'model', hasRead: () => true }), /scripts\/ is disabled/)
  store.applyOperations({ operations: [{ action: 'remove_file', name: 'evolve-foo', file_path: 'references/api.md' }], actor: 'model', hasRead: () => true })
  assert.ok(!fs.existsSync(path.join(store.skillDir('evolve-foo'), 'references', 'api.md')))
})

test('batch failure rolls back earlier operations and registry', () => {
  const { store } = makeStore()
  store.applyOperations({ operations: [{ action: 'create', name: 'evolve-foo', content: GOOD('evolve-foo') }], actor: 'model', hasRead: () => true })
  const file = path.join(store.skillDir('evolve-foo'), 'SKILL.md')
  const before = fs.readFileSync(file, 'utf8')
  const revBefore = store.getSkill('evolve-foo').rev
  assert.throws(() => store.applyOperations({
    operations: [
      { action: 'patch', name: 'evolve-foo', old_string: '## Steps', new_string: '## Steps CHANGED' },
      { action: 'write_file', name: 'evolve-foo', file_path: 'references/new.md', file_content: 'new' },
      { action: 'patch', name: 'evolve-foo', old_string: 'DOES NOT EXIST', new_string: 'x' },
    ],
    actor: 'model', hasRead: () => true,
  }), /old_string not found/)
  assert.equal(fs.readFileSync(file, 'utf8'), before)
  assert.ok(!fs.existsSync(path.join(store.skillDir('evolve-foo'), 'references', 'new.md')))
  assert.equal(store.getSkill('evolve-foo').rev, revBefore)
  assert.ok(fs.readFileSync(path.join(store.config.stateDir, 'ledger.jsonl'), 'utf8').includes('rolled_back'))
})

test('user-modified SKILL.md blocks auto patch/delete; other skill names refused', () => {
  const { store } = makeStore()
  store.applyOperations({ operations: [{ action: 'create', name: 'evolve-foo', content: GOOD('evolve-foo') }], actor: 'model', hasRead: () => true })
  assert.throws(() => store.applyOperations({ operations: [{ action: 'create', name: 'other-skill', content: GOOD('other-skill') }], actor: 'model', hasRead: () => true }), /invalid skill name/)
  const file = path.join(store.skillDir('evolve-foo'), 'SKILL.md')
  fs.appendFileSync(file, '\nuser edit\n')
  assert.throws(() => store.applyOperations({ operations: [{ action: 'patch', name: 'evolve-foo', old_string: '## Steps', new_string: '## Steps x' }], actor: 'model', hasRead: () => true }), /modified outside this plugin/)
  assert.equal(store.getSkill('evolve-foo').userModified, true)
})

test('delete archives into own archive, pinned refused; curator stale/archive with injected clock', () => {
  const { config, store, setClock, now } = makeStore({ curator: { enabled: true, staleAfterDays: 14, archiveAfterDays: 30, sweepIntervalHours: 24 } })
  store.applyOperations({ operations: [{ action: 'create', name: 'evolve-foo', content: GOOD('evolve-foo') }], actor: 'model', hasRead: () => true })
  store.applyOperations({ operations: [{ action: 'create', name: 'evolve-pinned', content: GOOD('evolve-pinned') }], actor: 'model', hasRead: () => true })
  store.setPinned('evolve-pinned', true)
  const t0 = Date.parse('2026-01-01T00:00:00Z')
  const curator = new Curator({ store, config, now })
  setClock(t0 + 15 * 86400000)
  let r = curator.run()
  assert.equal(r.stale, 1)
  assert.equal(store.getSkill('evolve-foo').state, 'stale')
  assert.equal(store.getSkill('evolve-pinned').state, 'active')
  setClock(t0 + 31 * 86400000)
  r = curator.run()
  assert.equal(r.archived, 1)
  assert.equal(store.getSkill('evolve-foo').state, 'archived')
  assert.ok(!fs.existsSync(store.skillDir('evolve-foo')))
  assert.ok(store.getSkill('evolve-foo').archivePath && fs.existsSync(store.getSkill('evolve-foo').archivePath))
  // pinned still active, delete refused
  assert.throws(() => store.applyOperations({ operations: [{ action: 'delete', name: 'evolve-pinned' }], actor: 'model', hasRead: () => true }), /pinned/)
})

test('recordUsage resets stale and counts; restore moves archived skill back', () => {
  const { store, setClock } = makeStore()
  store.applyOperations({ operations: [{ action: 'create', name: 'evolve-foo', content: GOOD('evolve-foo') }], actor: 'model', hasRead: () => true })
  store.setSkillState('evolve-foo', 'stale')
  store.recordUsage('evolve-foo', Date.parse('2026-02-01T00:00:00Z'))
  assert.equal(store.getSkill('evolve-foo').state, 'active')
  assert.equal(store.getSkill('evolve-foo').useCount, 1)
  store.archiveSkill('evolve-foo', 'test')
  assert.equal(store.getSkill('evolve-foo').state, 'archived')
  store.restoreSkill('evolve-foo')
  assert.equal(store.getSkill('evolve-foo').state, 'active')
  assert.ok(fs.existsSync(path.join(store.skillDir('evolve-foo'), 'SKILL.md')))
})

test('patch rejects ambiguity unless replace_all and cannot drop managed marker', () => {
  const { store } = makeStore()
  const content = GOOD('evolve-foo').replace('## Steps\n1. Run the recovery.', '## Steps\n- x\n- x')
  store.applyOperations({ operations: [{ action: 'create', name: 'evolve-foo', content }], actor: 'model', hasRead: () => true })
  assert.throws(() => store.applyOperations({ operations: [{ action: 'patch', name: 'evolve-foo', old_string: '- x', new_string: '- y' }], actor: 'model', hasRead: () => true }), /matched 2 times/)
  const r = store.applyOperations({ operations: [{ action: 'patch', name: 'evolve-foo', old_string: '- x', new_string: '- y', replace_all: true }], actor: 'model', hasRead: () => true })
  assert.equal(r.ok, true)
  assert.match(fs.readFileSync(path.join(store.skillDir('evolve-foo'), 'SKILL.md'), 'utf8'), /managed-by: dsh-self-evolve/)
  // creating an unrelated non-symlink file under non-evolve name is impossible by name rule
  assert.throws(() => store.applyOperations({ operations: [{ action: 'patch', name: 'evolve-missing', old_string: 'a', new_string: 'b' }], actor: 'model', hasRead: () => true }), /not managed/)
})

test('edit replaces whole SKILL.md (read-before-write), pin/unpin guard curator & delete, delete ledger records archived files', () => {
  const { store, setClock } = makeStore({ curator: { enabled: true, staleAfterDays: 14, archiveAfterDays: 30, sweepIntervalHours: 24 } })
  store.applyOperations({ operations: [{ action: 'create', name: 'evolve-foo', content: GOOD('evolve-foo') }], actor: 'model', hasRead: () => false })
  store.applyOperations({ operations: [{ action: 'write_file', name: 'evolve-foo', file_path: 'references/a.md', file_content: 'ref' }], actor: 'model', hasRead: () => true })
  // edit needs read
  assert.throws(() => store.applyOperations({ operations: [{ action: 'edit', name: 'evolve-foo', content: GOOD('evolve-foo') }], actor: 'model', hasRead: () => false }), /read-before-write/)
  const edited = GOOD('evolve-foo').replace('## Steps', '## Steps\n0. Edited note.')
  const r = store.applyOperations({ operations: [{ action: 'edit', name: 'evolve-foo', content: edited }], actor: 'model', hasRead: () => true })
  assert.equal(r.ok, true)
  assert.equal(store.getSkill('evolve-foo').rev, 2)
  const text = fs.readFileSync(path.join(store.skillDir('evolve-foo'), 'SKILL.md'), 'utf8')
  assert.match(text, /Edited note\./)
  assert.match(text, /managed-by: dsh-self-evolve; id: evolve-foo; rev: 2/)
  // pin does not need read; keeps entry from delete
  assert.equal(store.applyOperations({ operations: [{ action: 'pin', name: 'evolve-foo' }], actor: 'model', hasRead: () => false }).ok, true)
  assert.equal(store.getSkill('evolve-foo').pinned, true)
  assert.throws(() => store.applyOperations({ operations: [{ action: 'delete', name: 'evolve-foo' }], actor: 'model', hasRead: () => true }), /pinned/)
  // curator respects pinned
  setClock(Date.parse('2026-01-01T00:00:00Z') + 40 * 86400000)
  assert.equal(new Curator({ store, config: store.config, now: () => Date.now() }).run(addDays('2026-01-01T00:00:00Z', 40)).archived, 0)
  assert.equal(store.applyOperations({ operations: [{ action: 'unpin', name: 'evolve-foo' }], actor: 'model', hasRead: () => false }).ok, true)
  const del = store.applyOperations({ operations: [{ action: 'delete', name: 'evolve-foo' }], actor: 'model', hasRead: () => true })
  assert.equal(del.ok, true)
  const lines = fs.readFileSync(path.join(store.config.stateDir, 'ledger.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l))
  const last = lines[lines.length - 1]
  assert.equal(last.action, 'delete')
  const paths = last.files.map(f => f.path).sort()
  assert.deepEqual(paths, ['SKILL.md', 'references/a.md'])
  for (const f of last.files) assert.match(f.sha256, /^[0-9a-f]{64}$/)
  assert.ok(lines.some(l => l.action === 'pin') && lines.some(l => l.action === 'unpin'))
})

function addDays(iso, days) { return Date.parse(iso) + days * 86400000 }

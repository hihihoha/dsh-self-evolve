import test from 'node:test'
import assert from 'node:assert/strict'
import { validateSkillContent, validateSkillName, validateSupportPath, withMarker, parseFrontmatter, redactSecrets } from '../src/validate.js'

const goodSkill = (name = 'evolve-foo-bar') => `---
name: ${name}
description: Use when the user asks to recover a foo bar; restores the lost state step by step.
---

# Foo bar recovery

## When to use
When foo bar is missing.

## Steps
1. Run the recovery.
`

test('validateSkillName accepts and rejects correctly', () => {
  assert.equal(validateSkillName('evolve-foo-bar'), 'evolve-foo-bar')
  assert.throws(() => validateSkillName('foo-bar'), /invalid skill name/)
  assert.throws(() => validateSkillName('evolve-Foo'), /invalid skill name/)
  assert.throws(() => validateSkillName('evolve-a..b'), /invalid skill name/)
  assert.throws(() => validateSkillName('evolve-' + 'a'.repeat(60)), /too long/)
})

test('validateSkillContent accepts a good SKILL.md', () => {
  const v = validateSkillContent(goodSkill(), 'evolve-foo-bar', { maxSkillBytes: 16384 })
  assert.deepEqual(v.errors, [])
  assert.equal(v.meta.name, 'evolve-foo-bar')
})

test('validateSkillContent rejects bad name, missing description, disabled invocation, wrong prefix', () => {
  assert.ok(validateSkillContent(goodSkill('evolve-foo'), 'evolve-bar').errors.length > 0)
  const noDesc = goodSkill().replace(/description:.*\n/, '')
  assert.ok(validateSkillContent(noDesc, 'evolve-foo-bar').errors.some(e => /description/.test(e)))
  const disabled = goodSkill().replace('name: evolve-foo-bar\n', 'name: evolve-foo-bar\ndisable-model-invocation: true\n')
  assert.ok(validateSkillContent(disabled, 'evolve-foo-bar').errors.some(e => /disable-model-invocation/.test(e)))
  assert.ok(validateSkillContent('no frontmatter', 'evolve-x').errors.length > 0)
  assert.ok(validateSkillContent(goodSkill(), 'evolve-foo-bar', { maxSkillBytes: 50 }).errors.some(e => /too large/.test(e)))
})

test('validateSupportPath accepts allowed dirs and rejects traversal / scripts', () => {
  assert.equal(validateSupportPath('references/api.md'), 'references/api.md')
  assert.equal(validateSupportPath('templates/t.md'), 'templates/t.md')
  assert.throws(() => validateSupportPath('../escape.md'), /invalid|must be/)
  assert.throws(() => validateSupportPath('/etc/passwd'), /must be relative/)
  assert.throws(() => validateSupportPath('references/../../x.md'), /segment|invalid/)
  assert.throws(() => validateSupportPath('scripts/run.sh'), /scripts\/ is disabled/)
  assert.equal(validateSupportPath('scripts/run.sh', { allowScripts: true }), 'scripts/run.sh')
  assert.throws(() => validateSupportPath('SKILL.md'), /cannot be SKILL.md/)
  assert.throws(() => validateSupportPath('other/x.md'), /must start with/)
})

test('marker helpers and frontmatter parser', () => {
  const t = withMarker(goodSkill(), 'evolve-foo-bar', 2)
  assert.match(t, /<!-- managed-by: dsh-self-evolve; id: evolve-foo-bar; rev: 2 -->\n$/)
  const t2 = withMarker(t, 'evolve-foo-bar', 3)
  assert.equal((t2.match(/managed-by/g) || []).length, 1)
  const parsed = parseFrontmatter(t)
  assert.equal(parsed.meta.name, 'evolve-foo-bar')
  assert.match(parsed.meta.description, /Use when/)
})

test('redactSecrets masks obvious secrets', () => {
  const out = redactSecrets('key sk-abcdefghijklmnop password: hunter2 Authorization: Bearer abcdefghijklmnop')
  assert.ok(!out.includes('hunter2'))
  assert.ok(!out.includes('sk-abcdefghijklmnop'))
  assert.ok(out.includes('[redacted]'))
})

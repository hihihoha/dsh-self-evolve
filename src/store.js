import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {
  validateSkillName,
  validateSkillContent,
  validateSupportPath,
  sha256,
  withMarker,
} from './validate.js'

const OWNER = 'dsh-self-evolve'

function readJsonIfExists(file) {
  try {
    if (!fs.existsSync(file)) return undefined
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

function writeAtomic(file, text) {
  ensureDir(path.dirname(file))
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`
  fs.writeFileSync(tmp, text, 'utf8')
  fs.renameSync(tmp, file)
}

function dirBytes(dir) {
  let total = 0
  let files = 0
  if (!fs.existsSync(dir)) return { total: 0, files: 0 }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      const sub = dirBytes(p)
      total += sub.total
      files += sub.files
    } else if (entry.isFile()) {
      total += fs.statSync(p).size
      files += 1
    }
  }
  return { total, files }
}

/**
 * Owns everything the self-evolve plugin persists:
 *  - <skillsRoot>/evolve-<name>/SKILL.md  (+ references/ templates/ assets/ [scripts/])
 *  - <stateDir>/registry.json, ledger.jsonl, reviews.jsonl, state.json, backups/, archive/
 * Only directories registered here AND carrying the managed marker are ever touched.
 */
export class SkillStore {
  constructor({ config, logger = console, now = () => Date.now() }) {
    this.config = config
    this.logger = logger
    this.now = now
    this.skillsRoot = path.resolve(config.skillsRoot)
    this.stateDir = path.resolve(config.stateDir)
    this.registryFile = path.join(this.stateDir, 'registry.json')
    this.ledgerFile = path.join(this.stateDir, 'ledger.jsonl')
    this.reviewsFile = path.join(this.stateDir, 'reviews.jsonl')
    this.backupsRoot = path.join(this.stateDir, 'backups')
    this.archiveRoot = path.join(this.stateDir, 'archive')
    this.stateFile = path.join(this.stateDir, 'state.json')
    this.registry = { version: 1, skills: {} }
    this.state = {}
    this._init()
  }

  _init() {
    ensureDir(this.stateDir)
    const reg = readJsonIfExists(this.registryFile)
    if (reg && typeof reg === 'object' && reg.skills && typeof reg.skills === 'object') {
      this.registry = { version: 1, skills: reg.skills }
    }
    const st = readJsonIfExists(this.stateFile)
    if (st && typeof st === 'object') this.state = st
  }

  _saveRegistry() {
    writeAtomic(this.registryFile, JSON.stringify(this.registry, null, 2) + '\n')
  }

  saveState() {
    writeAtomic(this.stateFile, JSON.stringify(this.state, null, 2) + '\n')
  }

  _ledger(entry) {
    try {
      fs.appendFileSync(this.ledgerFile, JSON.stringify({ ts: new Date(this.now()).toISOString(), ...entry }) + '\n', 'utf8')
    } catch (e) {
      this.logger?.warn?.('[self-evolve] ledger append failed:', e?.message || e)
    }
  }

  saveReview(record) {
    try {
      ensureDir(this.stateDir)
      fs.appendFileSync(this.reviewsFile, JSON.stringify({ ts: new Date(this.now()).toISOString(), ...record }) + '\n', 'utf8')
    } catch (e) {
      this.logger?.warn?.('[self-evolve] review record failed:', e?.message || e)
    }
  }

  getSkill(name) {
    return this.registry.skills[name]
  }

  isOwned(name) {
    const e = this.registry.skills[name]
    return !!e && e.owner === OWNER
  }

  list() {
    return Object.values(this.registry.skills)
  }

  skillDir(name) {
    validateSkillName(name)
    return path.join(this.skillsRoot, name)
  }

  skillFile(name, rel = 'SKILL.md') {
    const dir = this.skillDir(name)
    const full = path.resolve(dir, rel)
    const rootWithSep = dir + path.sep
    if (full !== path.join(dir, 'SKILL.md') && !full.startsWith(rootWithSep)) {
      throw new Error('resolved path escapes the skill directory')
    }
    return full
  }

  _assertNotSymlink(p) {
    try {
      const st = fs.lstatSync(p)
      if (st.isSymbolicLink()) throw new Error('refusing to operate on a symlinked skill path')
    } catch (e) {
      if (e?.code === 'ENOENT') return
      throw e
    }
  }

  _assertOwned(name) {
    validateSkillName(name)
    const entry = this.registry.skills[name]
    if (!entry || entry.owner !== OWNER) throw new Error(`skill "${name}" is not managed by dsh-self-evolve`)
    if (entry.state === 'archived') throw new Error(`skill "${name}" is archived; restore/create a new one first`)
    return entry
  }

  _assertNotUserModified(name, entry) {
    const file = this.skillFile(name)
    if (!fs.existsSync(file)) throw new Error(`skill "${name}" has no SKILL.md on disk`)
    const current = fs.readFileSync(file, 'utf8')
    if (entry.contentSha256 && sha256(current) !== entry.contentSha256) {
      entry.userModified = true
      this._saveRegistry()
      throw new Error(`skill "${name}" was modified outside this plugin (sha256 mismatch); automatic patch/delete refused`)
    }
    return current
  }

  _backup(txn, name, rel) {
    const src = this.skillFile(name, rel)
    if (fs.existsSync(src)) {
      const dst = path.join(txn.backupDir, name, rel)
      ensureDir(path.dirname(dst))
      fs.copyFileSync(src, dst)
      txn.backups.push({ name, rel })
    } else {
      txn.created.push({ name, rel })
    }
  }

  _rollback(txn) {
    const modifiedFlags = Object.entries(this.registry.skills || {})
      .filter(([, e]) => e && e.userModified)
      .map(([n]) => n)
    for (const b of [...txn.backups].reverse()) {
      try {
        const src = path.join(txn.backupDir, b.name, b.rel)
        const dst = this.skillFile(b.name, b.rel)
        ensureDir(path.dirname(dst))
        fs.copyFileSync(src, dst)
      } catch (e) { this.logger?.warn?.('[self-evolve] rollback restore failed:', e?.message || e) }
    }
    for (const c of [...txn.created].reverse()) {
      try { fs.rmSync(this.skillFile(c.name, c.rel), { force: true }) } catch {}
    }
    for (const d of [...txn.createdDirs].reverse()) {
      try { fs.rmSync(d, { recursive: true, force: true }) } catch {}
    }
    this.registry = txn.registrySnapshot
    for (const n of modifiedFlags) {
      if (this.registry.skills[n]) this.registry.skills[n].userModified = true
    }
    try { this._saveRegistry() } catch {}
  }

  /**
   * Apply a single-skill batch atomically. Throws Error on validation/policy failure.
   * @param {{operations: object[], actor?: string, sessionId?: string|null, hasRead?: (name: string) => boolean}} params
   */
  applyOperations({ operations, actor = 'model', sessionId = null, hasRead = null }) {
    if (!Array.isArray(operations) || operations.length === 0) throw new Error('operations must be a non-empty array')
    const names = new Set(operations.map(o => o && o.name))
    if (names.size !== 1) throw new Error('all operations in a batch must target the same skill (single-skill batch)')
    const name = validateSkillName(operations[0].name)

    // Read-before-write policy (checked before any mutation, reported per op).
    if (actor === 'model') {
      if (typeof hasRead !== 'function') throw new Error('internal: missing read-set checker')
      for (const op of operations) {
        if (op.action === 'create') continue
        let overwritesExisting = false
        if (op.action === 'write_file' && op.file_path) {
          try {
            const rel = validateSupportPath(String(op.file_path), { allowScripts: !!this.config.limits.allowScripts })
            overwritesExisting = fs.existsSync(this.skillFile(name, rel))
          } catch { overwritesExisting = false }
        }
        const needsRead = op.action === 'patch' || op.action === 'edit' || op.action === 'remove_file' || op.action === 'delete' || overwritesExisting
        if (needsRead && !hasRead(name)) {
          throw new Error(`read-before-write: call skill("${name}") in this session before ${op.action}`)
        }
      }
    }

    const txn = {
      backupDir: path.join(this.backupsRoot, `${this.now()}-${crypto.randomUUID().slice(0, 8)}`),
      backups: [],
      created: [],
      createdDirs: [],
      registrySnapshot: JSON.parse(JSON.stringify(this.registry)),
      results: [],
      warnings: [],
      deleted: [],
    }
    const startedAt = this.now()
    try {
      for (const op of operations) this._applyOp(op, txn, name)
      this._saveRegistry()
      const deletedMap = new Map((txn.deleted || []).map(d => [d.path, d.sha256]))
      const files = [...new Set([
        ...txn.backups.map(b => b.rel),
        ...txn.created.map(c => c.rel),
        ...(txn.deleted || []).map(d => d.path),
      ])]
      this._ledger({
        actor, sessionId, action: operations.length === 1 ? operations[0].action : 'batch', name,
        ops: operations.map(o => ({ action: o.action, file_path: o.file_path || 'SKILL.md' })),
        files: files.map(rel => ({ path: rel, sha256: deletedMap.has(rel) ? deletedMap.get(rel) : this._existingSha(name, rel) })),
        backupPath: txn.backups.length ? txn.backupDir : null,
        result: 'ok', durationMs: this.now() - startedAt,
      })
      return { ok: true, name, results: txn.results, backupPath: txn.backups.length ? txn.backupDir : null, warnings: txn.warnings }
    } catch (e) {
      this._rollback(txn)
      this._ledger({ actor, sessionId, action: operations[0]?.action || 'unknown', name, result: 'rolled_back', reason: String(e?.message || e) })
      throw e
    }
  }

  _existingSha(name, rel) {
    try {
      const p = this.skillFile(name, rel)
      return fs.existsSync(p) ? sha256(fs.readFileSync(p, 'utf8')) : null
    } catch { return null }
  }

  _applyOp(op, txn, name) {
    const limits = this.config.limits
    const nowIso = new Date(this.now()).toISOString()
    switch (op.action) {
      case 'create': this._opCreate(op, txn, name, limits, nowIso); break
      case 'patch': this._opPatch(op, txn, name, limits, nowIso); break
      case 'edit': this._opEdit(op, txn, name, limits, nowIso); break
      case 'write_file': this._opWriteFile(op, txn, name, limits, nowIso); break
      case 'remove_file': this._opRemoveFile(op, txn, name, limits, nowIso); break
      case 'delete': this._opDelete(op, txn, name, nowIso); break
      case 'pin': this._opPin(op, txn, name, nowIso, true); break
      case 'unpin': this._opPin(op, txn, name, nowIso, false); break
      default: throw new Error(`unknown action "${op.action}"`)
    }
  }

  _opCreate(op, txn, name, limits, nowIso) {
    const dir = this.skillDir(name)
    if (fs.existsSync(dir)) throw new Error(`skill directory already exists for "${name}" (only plugin-created evolve-* skills can be created)`)
    const entry = this.registry.skills[name]
    if (entry && entry.state !== 'archived') throw new Error(`skill "${name}" is already registered`)
    const content = String(op.content ?? '')
    const v = validateSkillContent(content, name, limits)
    if (v.errors.length) throw new Error(v.errors.join('; '))
    ensureDir(this.skillsRoot)
    fs.mkdirSync(dir)
    txn.createdDirs.push(dir)
    txn.created.push({ name, rel: 'SKILL.md' })
    const finalText = withMarker(content, name, 1)
    const sha = sha256(finalText)
    writeAtomic(this.skillFile(name), finalText)
    this.registry.skills[name] = {
      name, dirName: name, owner: OWNER, state: 'active', pinned: false, rev: 1,
      createdAt: nowIso, updatedAt: nowIso, lastUsedAt: null, useCount: 0, patchCount: 0,
      contentSha256: sha, userModified: false,
    }
    txn.warnings.push(...v.warnings)
    txn.results.push({ action: 'create', name, path: this.skillFile(name), bytes: Buffer.byteLength(finalText, 'utf8'), sha256: sha, warnings: v.warnings })
  }

  _opPatch(op, txn, name, limits, nowIso) {
    const entry = this._assertOwned(name)
    const rel = op.file_path ? String(op.file_path) : 'SKILL.md'
    let targetRel = rel
    if (rel !== 'SKILL.md') targetRel = validateSupportPath(rel, { allowScripts: !!limits.allowScripts })
    const currentSkill = this._assertNotUserModified(name, entry)
    const file = this.skillFile(name, targetRel)
    if (!fs.existsSync(file)) throw new Error(`file not found in skill "${name}": ${targetRel}`)
    this._assertNotSymlink(file)
    const oldStr = String(op.old_string ?? '')
    const newStr = String(op.new_string ?? '')
    if (!oldStr) throw new Error('old_string must be non-empty')
    const current = targetRel === 'SKILL.md' ? currentSkill : fs.readFileSync(file, 'utf8')
    const parts = current.split(oldStr)
    const count = parts.length - 1
    if (count === 0) throw new Error(`old_string not found in ${targetRel}`)
    if (count > 1 && !op.replace_all) throw new Error(`old_string matched ${count} times in ${targetRel}; provide more context or set replace_all`)
    let next = parts.join(newStr)
    if (targetRel === 'SKILL.md') {
      next = withMarker(next, name, entry.rev + 1)
      const v = validateSkillContent(next, name, limits)
      if (v.errors.length) throw new Error(v.errors.join('; '))
      txn.warnings.push(...v.warnings)
    }
    this._backup(txn, name, targetRel)
    writeAtomic(file, next)
    if (targetRel === 'SKILL.md') {
      entry.rev = (entry.rev || 1) + 1
      entry.contentSha256 = sha256(next)
      entry.patchCount = (entry.patchCount || 0) + 1
    }
    entry.updatedAt = nowIso
    entry.userModified = false
    txn.results.push({ action: 'patch', name, file: targetRel, replaced: op.replace_all ? count : 1, rev: entry.rev })
  }

  _opWriteFile(op, txn, name, limits, nowIso) {
    const entry = this._assertOwned(name)
    const rel = validateSupportPath(op.file_path, { allowScripts: !!limits.allowScripts })
    const content = op.file_content
    if (typeof content !== 'string') throw new Error('file_content must be a string')
    const bytes = Buffer.byteLength(content, 'utf8')
    if (bytes > (limits.maxFileBytes ?? 65536)) throw new Error(`file too large (${bytes} > ${limits.maxFileBytes})`)
    this._assertNotUserModified(name, entry)
    const file = this.skillFile(name, rel)
    this._assertNotSymlink(file)
    const exists = fs.existsSync(file)
    const stats = dirBytes(this.skillDir(name))
    const oldSize = exists ? fs.statSync(file).size : 0
    if (stats.total - oldSize + bytes > (limits.maxTotalBytesPerSkill ?? 262144)) throw new Error('skill total size limit exceeded')
    if (!exists && stats.files >= (limits.maxFilesPerSkill ?? 20)) throw new Error('skill file count limit exceeded')
    this._backup(txn, name, rel)
    ensureDir(path.dirname(file))
    writeAtomic(file, content)
    entry.updatedAt = nowIso
    entry.userModified = false
    txn.results.push({ action: 'write_file', name, file: rel, bytes })
  }

  _opRemoveFile(op, txn, name, limits, nowIso) {
    const entry = this._assertOwned(name)
    const rel = validateSupportPath(op.file_path, { allowScripts: !!limits.allowScripts })
    this._assertNotUserModified(name, entry)
    const file = this.skillFile(name, rel)
    if (!fs.existsSync(file)) throw new Error(`file not found in skill "${name}": ${rel}`)
    this._assertNotSymlink(file)
    this._backup(txn, name, rel)
    fs.rmSync(file)
    entry.updatedAt = nowIso
    txn.results.push({ action: 'remove_file', name, file: rel })
  }

  _opDelete(op, txn, name, nowIso) {
    const entry = this._assertOwned(name)
    if (entry.pinned) throw new Error(`skill "${name}" is pinned; unpin it before deleting`)
    // Snapshot every file (relative path + sha256) BEFORE the directory is moved to archive so
    // the audit ledger still records exactly what was archived.
    const dir = this.skillDir(name)
    if (fs.existsSync(dir)) {
      const walk = (cur, relBase) => {
        for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
          const abs = path.join(cur, e.name)
          const rel = relBase ? `${relBase}/${e.name}` : e.name
          if (e.isDirectory()) walk(abs, rel)
          else if (e.isFile()) {
            try { txn.deleted.push({ path: rel, sha256: sha256(fs.readFileSync(abs, 'utf8')) }) } catch {}
          }
        }
      }
      walk(dir, '')
    }
    const archived = this._archiveDir(name)
    entry.state = 'archived'
    entry.archivedAt = nowIso
    entry.archivePath = archived
    entry.updatedAt = nowIso
    txn.results.push({ action: 'delete', name, archivedTo: archived })
  }

  _opEdit(op, txn, name, limits, nowIso) {
    const entry = this._assertOwned(name)
    this._assertNotUserModified(name, entry)
    const content = String(op.content ?? '')
    const v = validateSkillContent(content, name, limits)
    if (v.errors.length) throw new Error(v.errors.join('; '))
    const next = withMarker(content, name, entry.rev + 1)
    this._backup(txn, name, 'SKILL.md')
    writeAtomic(this.skillFile(name), next)
    entry.rev = (entry.rev || 1) + 1
    entry.contentSha256 = sha256(next)
    entry.updatedAt = nowIso
    entry.userModified = false
    txn.warnings.push(...v.warnings)
    txn.results.push({ action: 'edit', name, file: 'SKILL.md', rev: entry.rev, bytes: Buffer.byteLength(next, 'utf8'), warnings: v.warnings })
  }

  _opPin(op, txn, name, nowIso, pinned) {
    const entry = this._assertOwned(name)
    entry.pinned = pinned
    entry.updatedAt = nowIso
    txn.results.push({ action: pinned ? 'pin' : 'unpin', name, pinned })
  }

  _archiveDir(name) {
    const dir = this.skillDir(name)
    if (!fs.existsSync(dir)) throw new Error(`skill directory missing for "${name}"`)
    this._assertNotSymlink(dir)
    ensureDir(this.archiveRoot)
    let target = path.join(this.archiveRoot, name)
    if (fs.existsSync(target)) target = path.join(this.archiveRoot, `${name}-${this.now()}`)
    fs.renameSync(dir, target)
    return target
  }

  // ---- curator / user operations (no read-before-write; only own active skills) ----

  setPinned(name, pinned) {
    const entry = this.registry.skills[name]
    if (!entry || entry.owner !== OWNER) throw new Error(`skill "${name}" is not managed by dsh-self-evolve`)
    entry.pinned = !!pinned
    entry.updatedAt = new Date(this.now()).toISOString()
    this._saveRegistry()
    this._ledger({ actor: 'user', action: pinned ? 'pin' : 'unpin', name, result: 'ok' })
    return entry
  }

  setSkillState(name, state) {
    const entry = this._assertOwned(name)
    entry.state = state
    this._saveRegistry()
    this._ledger({ actor: 'curator', action: `state:${state}`, name, result: 'ok' })
    return entry
  }

  archiveSkill(name, reason = 'inactive') {
    const entry = this.registry.skills[name]
    if (!entry || entry.owner !== OWNER) throw new Error(`skill "${name}" is not managed by dsh-self-evolve`)
    if (entry.pinned) return { archived: false, pinned: true }
    if (entry.state === 'archived') return { archived: false, already: true }
    const target = this._archiveDir(name)
    const nowIso = new Date(this.now()).toISOString()
    entry.state = 'archived'
    entry.archivedAt = nowIso
    entry.archivePath = target
    entry.updatedAt = nowIso
    this._saveRegistry()
    this._ledger({ actor: 'curator', action: 'archive', name, reason, archivedTo: target, result: 'ok' })
    return { archived: true, archivedTo: target }
  }

  restoreSkill(name) {
    const entry = this.registry.skills[name]
    if (!entry || entry.owner !== OWNER) throw new Error(`skill "${name}" is not managed by dsh-self-evolve`)
    if (entry.state !== 'archived') throw new Error(`skill "${name}" is not archived`)
    const dir = this.skillDir(name)
    if (fs.existsSync(dir)) throw new Error(`cannot restore: directory already exists for "${name}"`)
    const src = entry.archivePath
    if (!src || !fs.existsSync(src)) throw new Error('archive copy not found')
    ensureDir(this.skillsRoot)
    fs.renameSync(src, dir)
    entry.state = 'active'
    entry.updatedAt = new Date(this.now()).toISOString()
    delete entry.archivedAt
    delete entry.archivePath
    this._saveRegistry()
    this._ledger({ actor: 'user', action: 'restore', name, result: 'ok' })
    return entry
  }

  recordUsage(name, now = this.now()) {
    const entry = this.registry.skills[name]
    if (!entry || entry.owner !== OWNER || entry.state === 'archived') return
    if (entry.userModified) return
    entry.useCount = (entry.useCount || 0) + 1
    entry.lastUsedAt = new Date(now).toISOString()
    if (entry.state === 'stale') entry.state = 'active'
    try { this._saveRegistry() } catch (e) { this.logger?.warn?.('[self-evolve] registry save failed:', e?.message || e) }
  }
}

import crypto from 'node:crypto'

export const NAME_RE = /^evolve-[a-z0-9]+(?:-[a-z0-9]+)*$/
export const MAX_NAME_LENGTH = 64
export const MAX_DESCRIPTION_LENGTH = 500
export const SUPPORT_DIRS = ['references/', 'templates/', 'assets/', 'scripts/']
export const MARKER_PREFIX = '<!-- managed-by: dsh-self-evolve;'

export function sha256(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex')
}

export function isManagedMarker(text) {
  return typeof text === 'string' && text.includes(MARKER_PREFIX)
}

/** Strip any existing self-evolve marker comments from the end of a SKILL.md body. */
export function stripManagedMarkers(text) {
  return String(text).replace(/\n*<!--\s*managed-by:\s*dsh-self-evolve;[\s\S]*?-->\s*$/m, '')
}

/** Append the canonical managed marker for a skill at revision `rev`. */
export function withMarker(text, name, rev) {
  const base = stripManagedMarkers(text).replace(/\s+$/, '')
  return `${base}\n\n<!-- managed-by: dsh-self-evolve; id: ${name}; rev: ${rev} -->\n`
}

export function validateSkillName(name) {
  if (typeof name !== 'string' || !name) throw new Error('name is required')
  if (name.length > MAX_NAME_LENGTH) throw new Error(`name too long (max ${MAX_NAME_LENGTH})`)
  if (!NAME_RE.test(name)) {
    throw new Error('invalid skill name: must match ^evolve-[a-z0-9]+(-[a-z0-9]+)*$ (lowercase, kebab-case, prefix evolve-)')
  }
  return name
}

function unquote(v) {
  const s = v.trim()
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1)
  }
  return s
}

/**
 * Minimal frontmatter parser for the two required scalar keys plus a few booleans.
 * It never rewrites the YAML; unknown keys are ignored and preserved verbatim.
 */
export function parseFrontmatter(text) {
  const src = String(text ?? '').replace(/^\uFEFF/, '')
  if (!src.startsWith('---')) throw new Error('SKILL.md must start with YAML frontmatter (---)')
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(src)
  if (!m) throw new Error('unterminated YAML frontmatter (missing closing ---)')
  const yaml = m[1]
  const body = src.slice(m[0].length)
  const meta = {}
  const lines = yaml.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line || /^\s/.test(line)) continue
    const idx = line.indexOf(':')
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    const rest = line.slice(idx + 1).trim()
    if (rest === '>' || rest === '|' || rest === '>-' || rest === '|-') {
      const parts = []
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) {
        parts.push(lines[++i].trim())
      }
      meta[key] = parts.join(rest.startsWith('>') ? ' ' : '\n')
    } else {
      meta[key] = unquote(rest)
    }
  }
  return { meta, body, yaml }
}

function truthy(v) {
  return typeof v === 'string' && ['true', 'yes', 'on', '1'].includes(v.trim().toLowerCase())
}

/**
 * Validate a full SKILL.md document for our own namespace.
 * @returns {{errors: string[], warnings: string[], meta: Record<string,string>, bodyLength: number}}
 */
export function validateSkillContent(content, expectedName, limits = {}) {
  const errors = []
  const warnings = []
  let meta = {}
  let body = ''
  try {
    if (typeof content !== 'string' || !content.trim()) throw new Error('content is required (full SKILL.md text)')
    const bytes = Buffer.byteLength(content, 'utf8')
    const maxBytes = limits.maxSkillBytes ?? 16384
    if (bytes > maxBytes) throw new Error(`SKILL.md too large (${bytes} bytes > ${maxBytes})`)
    const parsed = parseFrontmatter(content)
    meta = parsed.meta
    body = parsed.body
    if (!meta.name) errors.push('frontmatter.name is required')
    else if (meta.name !== expectedName) errors.push(`frontmatter.name "${meta.name}" must equal "${expectedName}"`)
    if (!meta.description) errors.push('frontmatter.description is required')
    else {
      const d = String(meta.description)
      if (d.length > MAX_DESCRIPTION_LENGTH) errors.push(`frontmatter.description too long (${d.length} > ${MAX_DESCRIPTION_LENGTH} chars)`)
      if (d.length < 20) warnings.push('description is short; routing quality may suffer (aim for a "Use when <trigger>. <behavior>." sentence)')
      if (!/(use when|当|用于|适用|when )/i.test(d)) warnings.push('description lacks an explicit trigger clause (e.g. "Use when ...")')
    }
    if (truthy(meta['disable-model-invocation'])) errors.push('disable-model-invocation: true is not allowed for self-evolved skills')
    if (meta['model-invocable'] && !truthy(meta['model-invocable'])) errors.push('model-invocable: false is not allowed for self-evolved skills')
    if (meta['user-invocable'] !== undefined && !truthy(meta['user-invocable'])) warnings.push('user-invocable: false disables /evolve-<name> invocation')
    if (!body.trim()) errors.push('SKILL.md body is empty')
  } catch (e) {
    errors.push(e?.message || String(e))
  }
  return { errors, warnings, meta, bodyLength: body.length }
}

/**
 * Validate and normalize a support-file path relative to a skill directory.
 * @returns {string} normalized posix-style relative path
 */
export function validateSupportPath(filePath, { allowScripts = false } = {}) {
  if (typeof filePath !== 'string' || !filePath) throw new Error('file_path is required')
  if (filePath === 'SKILL.md') throw new Error('file_path cannot be SKILL.md (use patch for the main file)')
  if (filePath.includes('\0') || filePath.includes('\\') || filePath.includes(':')) throw new Error('invalid file_path characters')
  if (filePath.startsWith('/') || /^[a-zA-Z]:/.test(filePath)) throw new Error('file_path must be relative')
  if (filePath.includes('//')) throw new Error('file_path has an empty segment')
  const parts = filePath.split('/')
  if (parts.some(p => !p || p === '.' || p === '..' || p.startsWith('.'))) throw new Error('invalid file_path: may not contain empty, "." or ".." segments')
  if (parts.length < 2) throw new Error('file_path must be under references/, templates/, assets/ or scripts/')
  const top = parts[0]
  if (!SUPPORT_DIRS.includes(top + '/')) throw new Error(`file_path must start with one of: ${SUPPORT_DIRS.join(', ')}`)
  if (top === 'scripts' && !allowScripts) throw new Error('scripts/ is disabled (limits.allowScripts=false)')
  for (const seg of parts) if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(seg)) throw new Error(`invalid file_path segment "${seg}"`)
  return parts.join('/')
}

/** Very small output redactor for secrets in transcripts passed to the review child. */
export function redactSecrets(text) {
  return String(text)
    .replace(/\b(sk-[A-Za-z0-9_-]{12,})\b/g, '[redacted-key]')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._\-]{12,}\b/gi, '$1[redacted]')
    .replace(/\b(api[_-]?key|token|secret|password)\b(\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)/gi, '$1$2[redacted]')
}

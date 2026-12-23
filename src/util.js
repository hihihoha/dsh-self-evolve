/** Small shared helpers for identifying DSH agents/sessions from event payloads. */

export function sessionIdOf(session) {
  if (!session) return undefined
  return session.id ?? session.header?.id ?? session.sessionId
}

export function agentSessionId(agent) {
  if (!agent) return undefined
  return agent.session?.id ?? agent.session?.header?.id ?? agent.id
}

export function agentIdOf(agent) {
  if (!agent) return undefined
  return agent.id ?? agent.session?.id ?? agent.session?.header?.id
}

export function dayKey(now = Date.now()) {
  const d = new Date(now)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function clip(text, max) {
  const s = String(text ?? '')
  return s.length > max ? `${s.slice(0, max)}…` : s
}

/** Extract readable text from a message content value (string or blocks array). */
export function blocksToText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (!block) continue
    if (typeof block === 'string') parts.push(block)
    else if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n')
}

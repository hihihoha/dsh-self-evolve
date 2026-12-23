import { agentSessionId } from './util.js'

export const SKILL_TOOL_NAME = 'self_evolve_skill'

const OP_SCHEMA = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: ['create', 'patch', 'edit', 'write_file', 'remove_file', 'delete', 'pin', 'unpin'],
      description: 'create: full SKILL.md text in content; patch: replace old_string with new_string; edit: replace the whole SKILL.md with content (last resort, read it first); write_file: add/overwrite a support file (file_path + file_content); remove_file: delete a support file; delete: archive the whole skill; pin: protect from curator and delete; unpin: remove that protection.',
    },
    name: { type: 'string', description: 'Skill name, must start with evolve- (lowercase kebab-case), e.g. evolve-session-log-recover.' },
    content: { type: 'string', description: 'For create or edit: complete SKILL.md text (YAML frontmatter with name/description + markdown body).' },
    old_string: { type: 'string', description: 'For patch: exact text to find (unique unless replace_all).' },
    new_string: { type: 'string', description: 'For patch: replacement text (empty string deletes the match).' },
    replace_all: { type: 'boolean', description: 'For patch: replace every occurrence instead of requiring a unique match.' },
    file_path: { type: 'string', description: 'Optional for patch; required for write_file/remove_file. Relative support path under references/, templates/, assets/ (scripts/ only if enabled).' },
    file_content: { type: 'string', description: 'For write_file: full text of the support file.' },
    reason: { type: 'string', description: 'For delete: short reason recorded in the audit ledger.' },
  },
  required: ['action', 'name'],
  additionalProperties: false,
}

export const SKILL_TOOL_DESCRIPTION =
  'Create or update ONE of your own self-evolved DSH skills (names start with evolve-). '
  + 'Use it after a turn revealed a reusable class-level workflow: patch an existing evolve-* skill first (edit replaces the whole file), or create a new umbrella. pin/unpin protect a skill from curator/delete. '
  + 'Operations are an ordered array applied atomically to one skill. '
  + 'READ-BEFORE-WRITE: load an existing skill with the `skill` tool in this session before patch / edit / overwriting or removing a support file / delete. '
  + 'SKILL.md frontmatter must contain name (= skill name) and description (<=500 chars; write it for retrieval: "Use when <situation, synonyms, tool names>. <behavior>."). '
  + 'delete archives the skill (never hard-deletes). scripts/ is disabled unless enabled in config. '
  + 'Returns a compact JSON result.'

/**
 * Raw ToolDefinition (same shape defineTool() produces) so this module needs no host-package import
 * and can be unit-tested outside DSH.
 */
export function createSkillTool({ store, telemetry }) {
  return {
    name: SKILL_TOOL_NAME,
    description: SKILL_TOOL_DESCRIPTION,
    parameters: {
      type: 'object',
      properties: {
        operations: { type: 'array', minItems: 1, description: 'Ordered operations for one skill (single-skill batch).', items: OP_SCHEMA },
      },
      required: ['operations'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value ?? '') }],
    },
    async execute(args, exec) {
      try {
        const sessionId = agentSessionId(exec?.agent) ?? 'unknown'
        const hasRead = (name) => telemetry.hasRead(sessionId, name)
        const res = store.applyOperations({ operations: args?.operations, actor: 'model', sessionId, hasRead })
        return JSON.stringify(res)
      } catch (e) {
        return JSON.stringify({ ok: false, error: String(e?.message || e) })
      }
    },
  }
}

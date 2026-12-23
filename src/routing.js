/**
 * Fixed, byte-stable routing guidance (via ctx.systemPrompt.section).
 * DSH's own skill catalog already tells the model to load relevant skills; this only
 * reinforces the evolve-* namespace. Kept tiny and static so it never churns the prompt prefix.
 */
export const ROUTING_GUIDANCE =
  '`evolve-*` skills are reusable procedures distilled in earlier sessions. '
  + 'When a task matches an evolve-* skill\'s description (even partially), load it with the `skill` tool before acting.'

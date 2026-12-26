import type { Part } from '../../../ai-providers/src/api'

export const NOTHING_TO_COMPACT = 'Nothing to compact'
type Notice = Extract<Part, { kind: 'notice' }>
const WORDS: Partial<Record<Notice['code'], string>> = {
  compacted: 'Compacted',
  steps: 'Step limit',
  max_tokens: 'Length limit',
  stopped: 'Stopped',
  no_tools: 'Without tools',
  tasks: '',
}
export function noticeWords({ code, text }: Pick<Notice, 'code' | 'text'>): string {
  if (code === 'refusal') return text ? `Declined: ${text}` : 'Declined'
  return WORDS[code] ?? text
}

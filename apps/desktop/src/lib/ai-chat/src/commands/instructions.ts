import type { Thread } from '../../../ai-providers/src/api'
import { foundNamed, rootOfSpace, wordsOf } from './found'

interface Kept {
  style?: string
  agent?: string
}
export type Held = Thread & Kept
export const STYLES: Readonly<Record<string, string>> = {
  default: '',
  concise: 'Answer as briefly as the question allows: no preamble, no recap, no lists where a sentence will do.',
  explanatory: 'Explain your reasoning as you go: why each step, what you considered and left out, in plain words.',
  teaching:
    'Teach rather than do: explain the idea, show one small step, and leave the next one for the reader to try.',
}
async function styleLine(style: string | undefined, root: string | null): Promise<string> {
  if (!style) return ''
  if (style in STYLES) return STYLES[style] ?? ''
  return root ? await wordsOf(await foundNamed('output-style', style, root)) : ''
}
export async function instructionsFor(thread: Thread): Promise<string> {
  const held = thread as Held
  const root = rootOfSpace(thread.space)
  const profile = held.agent && root ? await foundNamed('agent', held.agent, root) : null
  const lines = [await wordsOf(profile), await styleLine(held.style, root)]
  return lines.filter(Boolean).join('\n\n')
}

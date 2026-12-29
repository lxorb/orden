import { expect, test } from 'vitest'
import type { EngineEvent } from '../../../ai-providers/src/api'
import { newThread } from './threads'
import { type End, type Pen, written } from './writing'

test.each<[string, () => End]>([
  ['ends', () => ({ stop: 'end' })],
  [
    'fails',
    () => {
      throw new Error('The line broke')
    },
  ],
])('an answer that %s is told so once, leaves no call running, and nothing is written after it', async (_, ends) => {
  const thread = newThread('space', 'anthropic', 'claude-opus-5-5', 'high', 'approve')
  const events: EngineEvent[] = []
  let kept: Pen | null = null
  const sent = { thread, message: { text: 'Go', attachments: [] }, signal: new AbortController().signal }
  await written(
    sent,
    (event) => events.push(event),
    (pen) => {
      kept = pen
      pen.open()
      pen.say({ kind: 'tool', id: 'c1', verb: 'read_note', args: {}, state: 'running' })
      return Promise.resolve().then(ends)
    },
  )
  const [told, left] = [events.length, structuredClone(thread)]
  const late = kept as Pen | null
  late?.say({ kind: 'text', text: 'Late' })
  late?.steered('Late too')
  late?.named('late')
  late?.used({ input: 1, cached: 0, output: 1, reasoning: 0, window: null })
  expect(events).toHaveLength(told)
  expect(events.map((one) => one.type).filter((type) => type === 'done')).toEqual(['done'])
  expect(events.at(-1)?.type).toBe('done')
  expect(thread).toEqual(left)
  expect(thread.turns[1]?.parts[0]).toMatchObject({ state: 'error' })
})

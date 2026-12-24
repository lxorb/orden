import { describe, expect, test, vi } from 'vitest'
import type { Thread } from '../../../ai-providers/src/chat/types'
import type { Panel } from './types'

vi.mock('../../../tasks-model/src/api', () => ({
  listed: () => ({
    total: 2,
    tasks: [
      { at: 't1', text: 'Pay rent', due: '2020-01-01', priority: 1 },
      { at: 't2', text: 'Call mum' },
    ],
  }),
}))
const { planPrompt, showTasks } = await import('./todos')
function host() {
  const lines: { text: string; code?: string | undefined }[] = []
  const fake = { line: (_thread: Thread, text: string, code?: string) => lines.push({ text, code }) }
  return { fake: fake as unknown as Panel, lines }
}
const thread = { id: 't' } as Thread
const shown = (lines: { text: string }[]) =>
  JSON.parse(lines[0]?.text ?? '{}') as { tasks: { text: string }[]; filter?: string }
describe('/tasks', () => {
  test("today's todos, as rows the thread draws", async () => {
    const { fake, lines } = host()
    await showTasks(fake, thread, '')
    expect(lines[0]?.code).toBe('tasks')
    expect(shown(lines).tasks.map((one) => one.text)).toEqual(['Pay rent', 'Call mum'])
    expect(shown(lines).filter).toBeUndefined()
  })
  test('words after the command are shown above the rows', async () => {
    const { fake, lines } = host()
    await showTasks(fake, thread, 'what is urgent')
    expect(shown(lines)).toMatchObject({ filter: 'what is urgent' })
  })
})
describe('/today', () => {
  test('asks the model to plan, with what the reader added', () => {
    expect(planPrompt('gym at six')).toMatch(/^Plan my day\.[^]*gym at six$/)
  })
})

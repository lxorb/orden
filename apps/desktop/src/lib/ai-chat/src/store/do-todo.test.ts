import { todoRev } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'
import type { Todo } from '../../../tasks-model/src/api'
import { AGENT_WINDOW_VERBS } from '../../../agent-protocol/src/api'
import { prompt } from '../../../ui-kit/src/api'
import { chatStore } from '../api'
import { askOf, doWithAi, reachOf } from './do-todo'

const todo: Todo = {
  id: 'tabc',
  title: 'Book the train',
  description: 'Before Friday',
  labels: [],
  start: null,
  startTime: null,
  deadline: '2026-11-21',
  deadlineTime: null,
  priority: 0,
  done: false,
  doneAt: null,
  subtasks: [{ id: 's1', title: 'Pick a seat', done: true }],
  repeat: null,
  order: 1,
  created: 1,
}
describe('a todo done with AI', () => {
  test('is asked by its id, with what it holds, and ends with update_task on that id', () => {
    const asked = askOf(todo, '')
    expect(asked).toContain('Do this todo for me.')
    expect(asked).toContain('Id: tabc')
    expect(asked).toContain(`Rev: ${todoRev(todo)}\nDescription: Before Friday`)
    expect(asked).toContain('Deadline: 2026-11-21')
    expect(asked).toContain('[x] Pick a seat')
    expect(asked).toContain('update_task')
    expect(askOf(todo, 'Just do it.').startsWith('Just do it.')).toBe(true)
  })
  test('a repeating one is asked with the date it is on, to be named when it is ticked', () => {
    const asked = askOf({ ...todo, deadline: null, start: '2026-11-15', repeat: 'every week' }, '')
    expect(asked).toContain('Occurrence: 2026-11-15')
    expect(asked).toContain('pass that date as occurrence, or an empty occurrence when it says none')
    expect(askOf({ ...todo, deadline: null, repeat: 'every week' }, '')).toContain('Occurrence: none')
    expect(askOf(todo, '')).not.toContain('Occurrence:')
  })
  test('may use only update_task and list_tasks, and the groups that are turned on', () => {
    expect(reachOf([])).toEqual(['update_task', 'list_tasks'])
    const browser = reachOf(['browser'])
    expect(browser.some((one) => one.startsWith('browser_'))).toBe(true)
    expect(browser).not.toContain('read_note')
    const notes = reachOf(['notes'])
    expect(notes).toContain('read_note')
    expect(notes.some((one) => one.startsWith('browser_'))).toBe(false)
    expect(notes).not.toContain('edit_note')
    expect(reachOf(['edits'])).toContain('edit_note')
  })
  test('never reaches the terminal, files, processes, http or the reader’s own context, even with every group on', () => {
    const all = reachOf(['browser', 'notes', 'edits'])
    const never = Object.entries(AGENT_WINDOW_VERBS)
      .filter(([, scope]) => ['terminal', 'files', 'process', 'http', 'context'].includes(String(scope)))
      .map(([verb]) => verb)
    expect(never.length).toBeGreaterThan(0)
    for (const verb of [...never, 'run_command', 'files', 'process', 'http', 'run_agent'])
      expect(all).not.toContain(verb)
  })
  test('one press never starts it: it starts only once the reader agrees, and Cancel leaves it unstarted', async () => {
    const { chat } = await chatStore()
    const started = vi.spyOn(chat, 'startAside').mockImplementation(() => Promise.reject(new Error('not here')))
    const cancelled = doWithAi(todo, 'space')
    await vi.waitFor(() => expect(prompt.open).toBe(true))
    expect([prompt.mode, prompt.title, prompt.confirmLabel]).toEqual(['confirm', 'Book the train', 'Do with AI'])
    expect(started).not.toHaveBeenCalled()
    prompt.dismiss()
    expect(await cancelled).toBe(false)
    expect(started).not.toHaveBeenCalled()
    const agreed = doWithAi(todo, 'space')
    await vi.waitFor(() => expect(prompt.open).toBe(true))
    prompt.submit()
    expect(await agreed).toBe(true)
    expect(started).toHaveBeenCalledTimes(1)
  })
})

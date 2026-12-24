import { expect, test, vi } from 'vitest'
import { commandRowsLoaded, registerCommandRows } from '@orden/contracts'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const { blockCommands, blockRows } = await import('../src/api')
test('every slash row has a group and an icon, starting with the basic blocks', () => {
  const rows = blockRows()
  expect(rows.slice(0, 3).map((one) => one.label)).toEqual(['Paragraph', 'Heading 1', 'Heading 2'])
  expect(rows.filter((one) => !one.group || !one.icon?.length)).toEqual([])
  expect(rows.find((one) => one.label === 'Task list')?.markdown).toBe('- [ ]')
})
test('the groups follow each other once, with no group coming back further down', () => {
  const groups = blockRows().map((one) => one.group)
  const runs = groups.filter((one, at) => one !== groups[at - 1])
  expect(runs).toEqual([...new Set(groups)])
})
test('changing a heading level stays in the Paragraph menu, not in the slash menu', () => {
  const labels = blockRows().map((one) => one.label)
  expect(labels).not.toContain('One heading level up')
  expect(labels).not.toContain('One heading level down')
  expect(blockCommands().some((one) => one.id === 'paragraph.heading-up')).toBe(true)
})
test('a recording typed after a slash asks the note it was typed in whether it can run, and starts there', async () => {
  const ran: unknown[] = []
  const unregister = registerCommandRows('record', () =>
    Promise.resolve((view?: object) => [
      { id: 'dictate', label: 'Dictate', byHand: true, disabled: !view, run: () => void ran.push(view) },
    ]),
  )
  await commandRowsLoaded()
  const view = { state: { readOnly: false } } as never
  const block = blockCommands(view).find((one) => one.id === 'dictate')
  const slash = blockRows().find((one) => one.label === 'Dictate')
  expect(block).toMatchObject({ byHand: true, disabled: false })
  expect(slash?.ready?.(view)).toBe(true)
  block?.run()
  slash?.run(view)
  expect(ran).toEqual([view, view])
  unregister()
})

import { NEVER_OVER } from '@orden/contracts'
import { expect, test } from 'vitest'
import { tabOverview, workspace } from '../../workspace/src/api'
import { done } from './call'
import { Refused } from '../../reader-verbs/src/api'
import { verbsOf } from './table'
import { onViewSlip } from './view'

const READER = { agent: null }
test('a verb never moves what the reader sees: what it moved is put back and heard as a slip', async () => {
  const slips: string[] = []
  const unhear = onViewSlip((verb) => slips.push(verb))
  const pane = workspace.panes.focusedId
  const shown = () => workspace.panes.all.find((one) => one.id === pane)?.activeTabId ?? null
  const before = shown()
  const verbs = verbsOf({
    list_spaces: () => done(null),
    run_command: () => {
      tabOverview.open = true
      workspace.panes.activate(pane, 'a-tab-the-agent-opened')
      return done(null)
    },
    react: () => {
      tabOverview.open = true
      throw new Refused('failed', 'broke halfway')
    },
  })
  expect(await verbs.list_spaces('list_spaces', {}, READER, NEVER_OVER)).toEqual(done(null))
  expect(await verbs.run_command('run_command', {}, READER, NEVER_OVER)).toEqual(done(null))
  expect(tabOverview.open).toBe(false)
  expect(shown()).toBe(before)
  expect(await verbs.react('react', {}, READER, NEVER_OVER)).toMatchObject({ code: 'failed' })
  expect(tabOverview.open).toBe(false)
  expect(slips).toEqual(['run_command', 'react'])
  unhear()
})
test('a view put back leaves the keyboard in its pane, though the pointer rests over another', async () => {
  const keyed = workspace.panes.focusedId
  const pointed = workspace.panes.split('row', keyed)?.id ?? ''
  workspace.focusPane(keyed)
  workspace.panes.pointAt(pointed)
  const verbs = verbsOf({
    run_command: () => {
      workspace.focusPane(pointed)
      tabOverview.open = true
      return done(null)
    },
  })
  await verbs.run_command('run_command', {}, READER, NEVER_OVER)
  expect([workspace.panes.focusedId, workspace.panes.keyed.id]).toEqual([pointed, keyed])
})

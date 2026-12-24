import { expect, test } from 'vitest'
import { candidates, resting } from '../src/kinds'
import { file, ROOT, tab, world } from '../src/world.fixture'

test('a chat is never a row: no chat file, no open chat, no bookmark of one, even when it was opened lately', () => {
  const chat = `${ROOT}/Team/Thesis.chat`
  const all = candidates(
    world({
      files: [file('Plan.md'), file('Team/Thesis.chat')],
      tabs: [tab('t1', 'Thesis', { kind: 'chat', path: chat }), tab('t2', 'Plan', { path: `${ROOT}/Plan.md` })],
      recent: [chat],
      bookmarks: [{ kind: 'block', path: 'Team/Thesis.chat#^01K6Z8', text: 'the figures' }],
    }),
  )
  const rows = [...all.map((one) => one.item), ...resting(all, { recent: [chat], active: null }, () => 1, 20)]
  const paths = rows.map((row) => (row.kind === 'tab' ? row.tab.path : row.path))
  expect(new Set(paths)).toEqual(new Set([`${ROOT}/Plan.md`]))
})

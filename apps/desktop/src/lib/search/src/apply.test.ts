import { expect, test } from 'vitest'
import { changesFor } from './apply'
import type { Hit } from '@orden/scan/search/match'
import { parseQuery, phrased } from '@orden/scan/search/query'

const NOTE = '/space/Work/One.md'
type Row = number | [line: number, text: string]
const hitsOn = (path: string, body: string, rows: readonly Row[]): Hit[] =>
  rows.map((row) => {
    const [line, text] = typeof row === 'number' ? [row, (body.split('\n')[row] ?? '').trim()] : row
    return { path, name: 'One', line, text, ranges: [] }
  })
async function after(query: string, body: string, chosen: Row[], replacement: string, leftOut: Row[] = []) {
  const [hits, spared] = [hitsOn(NOTE, body, chosen), hitsOn(NOTE, body, leftOut)]
  const asked = phrased(parseQuery(query))
  const made = await changesFor(asked, hits, spared, replacement, '/space', () => Promise.resolve(body))
  return made[0]?.after ?? body
}
const PLAN = 'The quarterly plan is due.\nA plan, quarterly or not.'
const PLANNED = 'The annual plan is due.\nA plan, quarterly or not.'
const TASKS = '- [ ] The quarterly plan is due\n- [ ] A plan, quarterly or not'
const TASKED = '- [ ] The annual plan is due\n- [ ] A plan, quarterly or not'
test.each([
  ['words typed together as the words they make', 'quarterly plan', PLAN, [0, 1], 'annual plan', PLANNED],
  ['and within one side of an either-or', '(quarterly plan) OR budget', PLAN, [0, 1], 'annual plan', PLANNED],
  ['and on a task', 'task:quarterly plan', TASKS, [0, 1], 'annual plan', TASKED],
  ['and in the content', 'content:quarterly content:plan', TASKS, [0, 1], 'annual plan', TASKED],
  ['and after a section', 'section:B quarterly plan', '# B\n\nquarterly plan', [2], 'plan', '# B\n\nplan'],
  ['but not words typed apart', 'plan -draft quarterly', '- [ ] plan the quarterly', [0], 'X', '- [ ] X the X'],
  ['a word with brackets as typed', 'print()', 'call print() now', [0], 'log()', 'call log() now'],
  ['what a pattern caught', '/(\\w+), (\\w+)/', 'Doe, John\nRoe, Jane', [0, 1], '$2 $1', 'John Doe\nJane Roe'],
  ['only the lines ticked', 'alpha', 'alpha a\nb\nalpha c', [2], 'gamma', 'alpha a\nb\ngamma c'],
  ['nothing where a path term does not hold', 'path:Home/ alpha', 'alpha', [0], 'gamma', 'alpha'],
])('a replacement changes %s', async (_what, query, body, chosen, replacement, expected) => {
  expect(await after(query, body, chosen, replacement)).toBe(expected)
})
test('a word stored as letters and marks is replaced, and the marks around it stay as stored', async () => {
  const body = 'Kla\u0308rung der U\u0308bung fu\u0308r alle'
  const made = await after('übung', body, [[0, 'Klärung der Übung für alle']], 'Probe')
  expect(made).toBe('Kla\u0308rung der Probe fu\u0308r alle')
})
test.each<[why: string, body: string, chosen: Row[], leftOut: Row[], expected: string]>([
  ['where it went when lines came in above it', 'tulip new\ntulip', [[0, 'tulip']], [], 'tulip new\nrose'],
  ['nowhere when it no longer says what was listed', 'tulip', [[0, 'tulip gone']], [], 'tulip'],
  ['alone among twins that are where they were', 'tulip\nx\ntulip', [2], [0], 'tulip\nx\nrose'],
  ['with its twins when all were ticked and moved', 'new\ntulip\ntulip', [[0, 'tulip'], 1], [], 'new\nrose\nrose'],
  ['nowhere when the twin left out may be the one there', 'x\ntulip', [1], [[0, 'tulip']], 'x\ntulip'],
  ['nowhere when another twin came', 'tulip\ntulip\ntulip', [1], [0], 'tulip\ntulip\ntulip'],
  ['nowhere when it moved and a twin came', 'x\ntulip\ntulip', [[0, 'tulip']], [], 'x\ntulip\ntulip'],
])('a ticked line is changed %s', async (_why, body, chosen, leftOut, expected) => {
  expect(await after('tulip', body, chosen, 'rose', leftOut)).toBe(expected)
})
test('each note is read once and handed back with the way to undo it, and one that is gone is skipped', async () => {
  const notes: Record<string, string> = { '/space/A.md': 'alpha\nalpha', '/space/B.md': 'alpha' }
  const hits = [...hitsOn('/space/A.md', 'alpha\nalpha', [0, 1]), ...hitsOn('/space/Gone.md', 'alpha', [0])]
  const all = [...hits, ...hitsOn('/space/B.md', 'alpha', [0])]
  const textOf = (path: string) => Promise.resolve(notes[path] ?? null)
  const made = await changesFor(parseQuery('alpha'), all, [], 'be', '/space', textOf)
  expect(made.map((one) => [one.path, one.before, one.after])).toEqual([
    ['/space/A.md', 'alpha\nalpha', 'be\nbe'],
    ['/space/B.md', 'alpha', 'be'],
  ])
  expect(made[1]?.edits).toEqual([{ from: 0, to: 5, insert: 'be' }])
  expect(made[1]?.back).toEqual([{ from: 0, to: 2, insert: 'alpha' }])
})

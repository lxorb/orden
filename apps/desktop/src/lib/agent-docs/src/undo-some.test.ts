import { describe, expect, test } from 'vitest'
import { deskOpen, deskWith, putBack, undoAgent, undoSome } from './test-desk'
import { touchedBy, wholeText } from './api'
import { editNote, writeNote } from './edit'
import { Track } from './track'
import { tracksMoved, tracksOf } from './tracks'

const A = { path: 'a.md' }
type Desk = ReturnType<typeof deskWith>['desk']
let made = 0
function anAgent() {
  made++
  return { id: `some-${String(made)}`, name: 'Orden Claude' }
}
const idsOf = (agent: { id: string }, path = 'a.md') => tracksOf(agent.id).get(`/space/${path}`)?.ids ?? []
const swap = (desk: Desk, agent: { id: string; name: string }, quote: string, replace: string, at = A) =>
  editNote(desk, agent, at, [{ at: { quote }, replace }])

const BACK = { b1: [1], b2: [2], b12: [1, 2] } as const
const AGAIN = { a1: 'b1', a2: 'b2', a12: 'b12' } as const
const STEPS = ['b1', 'b2', 'b12', 'a1', 'a2', 'a12', 'make', 'ctrl-z', 'type', 'reopen'] as const
type Edit = 1 | 2 | 3
const SPANS: Record<Edit, (on: ReadonlySet<Edit>) => [string, string]> = {
  1: () => ['one', 'three'],
  2: (on) => ['two', on.has(3) ? 'six' : 'four'],
  3: (on) => [on.has(2) ? 'four' : 'two', 'six'],
}
const has = <T extends object>(record: T, key: PropertyKey): key is keyof T => key in record
function world() {
  const { pane: first, open, close } = deskOpen('a.md', 'one two .')
  let pane = first
  const track = new Track('agent', () => undefined)
  track.catchUp(pane.note)
  for (const [from, insert] of [
    [0, 'three'],
    [6, 'four'],
  ] as const) {
    track.land(track.making([{ from, to: from + 3, insert }]), pane.note)
  }
  const [id1 = '', id2 = ''] = track.ids
  const idOf = { 1: id1, 2: id2, 3: '' }
  const standing = new Set<Edit>([1, 2])
  const second = () => (standing.has(3) ? 'six' : standing.has(2) ? 'four' : 'two')
  let typed = 0
  let history: { ids: Edit[]; on: boolean; typed: number }[] = [
    { ids: [1], on: true, typed: 0 },
    { ids: [2], on: true, typed: 0 },
  ]
  const tokens = new Map<string, Edit[]>()
  const turned = (ids: Edit[], on: boolean) => {
    for (const id of ids) {
      if (on) standing.add(id)
      else standing.delete(id)
    }
    if (on) for (const [token, held] of tokens) if (held.some((id) => ids.includes(id))) tokens.delete(token)
  }
  const step = (one: (typeof STEPS)[number]) => {
    if (has(BACK, one)) {
      const ids: Edit[] = BACK[one].filter((id) => standing.has(id))
      if (ids.includes(2) && standing.has(3)) ids.push(3)
      const turn = track.undoing(new Set(BACK[one].map((id) => idOf[id])), one)
      expect(turn?.ids.length ?? 0).toBe(ids.length)
      if (!turn) return
      track.land(turn, pane.note)
      history.push({ ids, on: false, typed: 0 })
      turned(ids, false)
      tokens.set(one, ids)
    } else if (has(AGAIN, one)) {
      const ids = tokens.get(AGAIN[one])
      const turn = track.puttingBack(AGAIN[one])
      expect(turn?.ids.length).toBe(ids?.length)
      if (!turn || !ids) return
      track.land(turn, pane.note)
      history.push({ ids, on: true, typed: 0 })
      turned(ids, true)
    } else if (one === 'make') {
      if (standing.has(3)) return
      for (const token of tokens.keys()) track.forgetTaken(token)
      tokens.clear()
      const from = pane.text.indexOf(second())
      track.land(track.making([{ from, to: from + second().length, insert: 'six' }]), pane.note)
      idOf[3] = track.ids.at(-1) ?? ''
      history.push({ ids: [3], on: true, typed: 0 })
      turned([3], true)
    } else if (one === 'ctrl-z') {
      const last = history.pop()
      pane.undo()
      if (!last) return
      turned(last.ids, !last.on)
      typed -= last.typed
    } else if (one === 'type') {
      pane.type(pane.text.length, '!')
      history.push({ ids: [], on: true, typed: 1 })
      typed++
    } else {
      close('a.md')
      pane = open('a.md')
      track.catchUp(pane.note)
      history = []
    }
  }
  const check = (told: string) => {
    const words = (one: string, two: string) => `${one} ${two} .${'!'.repeat(typed)}`
    expect(pane.text, told).toBe(words(standing.has(1) ? 'three' : 'one', second()))
    expect(new Set(track.ids), told).toEqual(new Set([...standing].map((id) => idOf[id])))
    for (const id of standing) {
      const spans = track.spansOf(idOf[id]).map((span) => [span.removed, pane.text.slice(span.from, span.to)])
      expect(spans, told).toEqual([SPANS[id](standing)])
    }
    const all = track.undoing(null)
    expect((all?.changes.apply(all.before) ?? pane.note.live.text).toString(), told).toBe(words('one', 'two'))
  }
  return { step, check }
}
test('whatever the edits of an agent go through, the note holds those that stand, and taking all back leaves only the reader’s words', () => {
  const walk = (steps: readonly (typeof STEPS)[number][], left: number) => {
    const { step, check } = world()
    for (const one of steps) step(one)
    check(steps.join(' '))
    if (left) for (const one of STEPS) walk([...steps, one], left - 1)
  }
  walk([], 4)
})
test('a change taken back takes a later edit that rewrote its words with it', async () => {
  const { desk, pane } = deskOpen('a.md', 'alpha')
  const agent = anAgent()
  await swap(desk, agent, 'alpha', 'beta gamma')
  await swap(desk, agent, 'gamma', 'delta')
  expect(pane.text).toBe('beta delta')
  const [first = '', second] = idsOf(agent)
  expect(await undoSome(desk, agent, A, new Set([first]))).toEqual([first, second])
  expect(pane.text).toBe('alpha')
})
test.each(['open', 'closed'])(
  'with the note %s, words another program wrote above and below the edit stay when it is undone',
  async (how) => {
    const { desk, panes, disk } = deskWith({ 'a.md': '# A\n\none\n\nend' }, how === 'open' ? ['a.md'] : [])
    const agent = anAgent()
    await swap(desk, agent, 'one', 'ten\nand more')
    disk.set('/space/a.md', '# A and B\n\nten\nand more\n\nend, or not')
    panes['a.md']?.note.readFromDisk('# A and B\n\nten\nand more\n\nend, or not')
    await undoAgent(desk, agent, A)
    expect(await desk.noteText('/space/a.md')).toBe('# A and B\n\none\n\nend, or not')
  },
)
test('what a reader types between two places an agent rewrote stays between them', async () => {
  const { desk, pane } = deskOpen('a.md', '# A\n\none two\n\nend')
  const agent = anAgent()
  await writeNote(desk, agent, A, '# B\n\none two\n\nthe end', wholeText('# A\n\none two\n\nend').rev)
  pane.type(pane.text.indexOf(' two'), ' and')
  await undoAgent(desk, agent, A)
  expect(pane.text).toBe('# A\n\none and two\n\nend')
})
describe('in a closed note', () => {
  test('one change goes and comes back, through what was written there since', async () => {
    const { desk, fileOf, disk } = deskWith({ 'a.md': 'one two' })
    const agent = anAgent()
    await swap(desk, agent, 'one', 'ONE')
    await swap(desk, agent, 'two', 'TWO')
    disk.set('/space/a.md', 'ONE TWO three')
    const second = idsOf(agent).slice(1)
    await undoSome(desk, agent, A, new Set(second), 'rewind-1')
    expect(fileOf('a.md')).toBe('ONE two three')
    disk.set('/space/a.md', 'zero ONE two three')
    expect(await putBack(desk, agent, A, 'rewind-1')).toEqual(second)
    expect(fileOf('a.md')).toBe('zero ONE TWO three')
  })
  test('a refused write keeps what would have gone, or come back, to be asked for again', async () => {
    const { desk, fileOf, refusing } = deskWith({ 'a.md': 'one two' })
    const agent = anAgent()
    await swap(desk, agent, 'two', 'TWO')
    const ids = idsOf(agent)
    const some = () => undoSome(desk, agent, A, new Set(ids), 'rewind-1')
    refusing.next = true
    expect(await some()).toEqual([])
    expect([idsOf(agent), fileOf('a.md')]).toEqual([ids, 'one TWO'])
    expect(tracksOf(agent.id).get('/space/a.md')?.holds('rewind-1')).toBe(false)
    expect(await some()).toEqual(ids)
    expect(fileOf('a.md')).toBe('one two')
    refusing.next = true
    expect(await putBack(desk, agent, A, 'rewind-1')).toEqual([])
    expect([idsOf(agent), fileOf('a.md')]).toEqual([[], 'one two'])
    expect(await putBack(desk, agent, A, 'rewind-1')).toEqual(ids)
    expect(fileOf('a.md')).toBe('one TWO')
  })
  test.each([
    ['refused', 0, ['zero one TWO', 'zero one two']],
    ['written', 1, ['zero one two', 'zero one two']],
  ])(
    'opened and typed in while its write is %s, it loses the agent’s words, not the ones beside them',
    async (_how, written, texts) => {
      const { desk, open, disk } = deskWith({ 'a.md': 'one two' })
      const agent = anAgent()
      await swap(desk, agent, 'two', 'TWO')
      const panes: ReturnType<typeof open>[] = []
      desk.replaceInNotes = (changes) => {
        if (written) for (const one of changes) disk.set(one.path, one.after)
        const pane = open('a.md')
        panes.push(pane)
        tracksOf(agent.id).get('/space/a.md')?.catchUp(pane.note)
        pane.type(0, 'zero ')
        return Promise.resolve(written)
      }
      const seen: (string | undefined)[] = []
      for (const undone of [written, 1 - written]) {
        expect(await undoAgent(desk, agent, A)).toEqual({ undone })
        seen.push(panes[0]?.text)
      }
      expect(seen).toEqual(texts)
    },
  )
})
describe('a note an agent edited, moved', () => {
  test('is still the agent’s to take back, at its new name', async () => {
    const { desk, disk, fileOf } = deskWith({ 'Heron.md': 'A heron strikes' })
    const agent = anAgent()
    await swap(desk, agent, 'strikes', 'STRIKES', { path: 'Heron.md' })
    disk.set('/space/Bird.md', disk.get('/space/Heron.md') ?? '')
    disk.delete('/space/Heron.md')
    tracksMoved('/space/Heron.md', '/space/Bird.md')
    expect([idsOf(agent, 'Heron.md').length, idsOf(agent, 'Bird.md').length]).toEqual([0, 1])
    expect(touchedBy('/space/Heron.md')).toEqual([])
    expect(touchedBy('/space/Bird.md').map((one) => one.id)).toEqual([agent.id])
    expect(await undoAgent(desk, agent, { path: 'Bird.md' })).toEqual({ undone: 1 })
    expect(fileOf('Bird.md')).toBe('A heron strikes')
    expect(touchedBy('/space/Bird.md')).toEqual([])
  })
  test('goes with the folder it is in, and its version from before is not kept twice', async () => {
    const { desk, disk, written } = deskWith({ 'Old/a.md': 'one two' })
    const agent = anAgent()
    await swap(desk, agent, 'one', 'ONE', { path: 'Old/a.md' })
    disk.set('/space/New/a.md', disk.get('/space/Old/a.md') ?? '')
    disk.delete('/space/Old/a.md')
    tracksMoved('/space/Old', '/space/New')
    expect(idsOf(agent, 'New/a.md')).toHaveLength(1)
    await swap(desk, agent, 'two', 'TWO', { path: 'New/a.md' })
    expect(idsOf(agent, 'New/a.md')).toHaveLength(2)
    expect(written.map((one) => one.keeping?.snapshot)).toEqual([true, false])
  })
  test('onto a name with a track of its own keeps both, each back when the way is clear', async () => {
    const { desk, disk, fileOf } = deskWith({ 'A.md': 'aaa', 'B.md': 'bbb' })
    const agent = anAgent()
    await swap(desk, agent, 'bbb', 'BBB', { path: 'B.md' })
    await swap(desk, agent, 'aaa', 'AAA', { path: 'A.md' })
    const heldBack = disk.get('/space/B.md') ?? ''
    const undone = async (words: string) => {
      expect(idsOf(agent, 'B.md')).toHaveLength(1)
      expect(touchedBy('/space/B.md').map((one) => one.edits)).toEqual([1])
      expect(await undoAgent(desk, agent, { path: 'B.md' })).toEqual({ undone: 1 })
      expect(fileOf('B.md')).toBe(words)
    }
    disk.set('/space/B.md', disk.get('/space/A.md') ?? '')
    disk.delete('/space/A.md')
    tracksMoved('/space/A.md', '/space/B.md')
    await undone('aaa')
    disk.set('/space/A.md', 'aaa')
    disk.set('/space/B.md', heldBack)
    tracksMoved('/space/B.md', '/space/A.md')
    await undone('bbb')
  })
})

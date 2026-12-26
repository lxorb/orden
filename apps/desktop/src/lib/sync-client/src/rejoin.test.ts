import { TEXT } from '@orden/rooms'
import { seedUpdate, textops } from '@orden/sync-core'
import { describe, expect, test } from 'vitest'
import * as Y from 'yjs'
import { inline } from './classify'
import type { Core } from './core'
import { Doc, HERE } from './docs'
import type { SpaceState } from './places'
import { rejoin } from './rejoin'

const BASE = 'one two three\n'
const said = (words: readonly string[]) => `${words.join(' ')}\n`
function changed(text: string, word: string): string[] {
  const words = text.trim().split(' ')
  return [
    text,
    ...[0, words.length].map((at) => said([...words.slice(0, at), word, ...words.slice(at)])),
    ...words.map((_, at) => said(words.filter((_one, other) => other !== at))),
  ]
}
class Peer {
  private readonly doc = new Y.Doc()
  constructor(start: Uint8Array) {
    Y.applyUpdateV2(this.doc, start)
    this.doc.clientID = 7
  }
  says(text: string): Uint8Array {
    const words = this.doc.getText(TEXT)
    textops(words, words.toJSON(), text)
    return Y.encodeStateAsUpdateV2(this.doc)
  }
}
const START = seedUpdate('n', 1, BASE)
function here(local: string) {
  let [clock, held, kept] = [10, 0, true]
  const doc = Doc.fresh(
    'n',
    'words',
    1,
    3,
    () => ++clock,
    () => undefined,
    START,
    1,
  )
  const lost: string[] = []
  const world = { now: () => 5, classify: inline }
  const core = {
    world,
    device: 'd',
    met: () => undefined,
    isHeld: () => held > 0,
    current: () => kept,
    hold: () => {
      held++
    },
    queue: (_: unknown, { keep }: { keep: { text: string } }) => lost.push(keep.text),
  }
  const type = (text: string) => {
    doc.write((live) => {
      textops(live.getText(TEXT), doc.text(), text, HERE)
    })
  }
  type(local)
  doc.flush()
  const space = { paths: () => new Map<string, string>() }
  const meet = (update: Uint8Array, seq: number) =>
    rejoin(core as unknown as Core, space as unknown as SpaceState, doc, update, seq, 5, null)
  const state = () => ({ text: doc.text(), account: doc.confirmedText(), seq: doc.seq, epoch: doc.epoch, held, lost })
  const goes = () => {
    kept = false
  }
  return { doc, world, type, meet, state, goes, holds: core.hold }
}
type Here = ReturnType<typeof here>
describe('a room that took only some of what was typed in it (lxorb/orden-issues#3104)', () => {
  function typing(start: string) {
    const one = here(start)
    const sent: Uint8Array[] = []
    const [live, first] = [one.doc.open(), one.doc.whole()]
    live.on('update', (update: Uint8Array) => sent.push(update))
    one.doc.sendsEach(true)
    const edit = (at: number, gone: number, words: string) => {
      live.transact(() => {
        live.getText(TEXT).delete(at, gone)
        live.getText(TEXT).insert(at, words)
      }, HERE)
    }
    const room = (got: number) => {
      const doc = new Y.Doc()
      Y.applyUpdateV2(doc, first)
      for (const update of sent.slice(0, got)) Y.applyUpdate(doc, update)
      return doc
    }
    return { doc: one.doc, edit, room, sent }
  }
  test('has the note as it stood after the last change it took', () => {
    const { doc, edit, room } = typing(BASE)
    edit(4, 4, '')
    edit(4, 0, 'new ')
    doc.flush()
    expect(doc.sharedWith(Y.encodeStateAsUpdateV2(room(1)))).toBe('one three\n')
  })
  test('has a version this device had, whatever was typed, sent and changed there', () => {
    let at = 7
    const roll = (below: number) => {
      at = (Math.imul(at, 1664525) + 1013904223) >>> 0
      return Math.floor((at / 2 ** 32) * below)
    }
    for (let run = 0; run < 500; run++) {
      const { doc, edit, room, sent } = typing(`mine ${BASE}`)
      const versions = [{ text: doc.text(), cut: false }]
      const types = (times: number) => {
        for (let left = times; left; left--) {
          const from = roll(doc.text().length - 6)
          const cut = roll(3) === 0
          edit(from, cut ? 1 + roll(5) : roll(3), cut ? '' : 'new words'.slice(roll(8)))
          versions.push({ text: doc.text(), cut })
          if (!roll(3)) doc.flush()
        }
      }
      types(roll(9))
      const got = roll(sent.length + 1)
      doc.sendsEach(false)
      types(roll(4))
      doc.flush()
      const there = room(got)
      const words = there.getText(TEXT)
      if (words.length > 9) words.delete(roll(words.length - 9), 1 + roll(8))
      const after = versions.slice(got + 1).findIndex(({ cut }) => !cut)
      const may = versions.slice(got, after < 0 ? undefined : got + 1 + after)
      expect(may.map(({ text }) => text)).toContain(doc.sharedWith(Y.encodeStateAsUpdateV2(there)))
    }
  })
  test.each([true, false])('keeps a long unconfirmed text in few records, in a room %s', (on) => {
    const { doc, edit } = typing(BASE)
    doc.sendsEach(on)
    for (let typed = 0; typed < 3000; typed++) {
      edit(0, 0, 'k')
      if (typed % 40 === 0) doc.flush()
    }
    doc.flush()
    expect(doc.pending.length).toBeLessThan(on ? 1003 : 3)
    const again = Doc.fromRow(doc.row(), doc.numbers(), 'words', Date.now, () => undefined)
    expect(again.text()).toBe('k'.repeat(3000) + BASE)
  })
})
interface Meanwhile {
  name: string
  does: (one: Here, room: Uint8Array) => unknown
}
const typed = (one: Here) => {
  one.type(`new ${one.doc.text()}`)
}
const undone = (one: Here) => {
  const was = one.doc.text()
  typed(one)
  one.type(was)
}
const MEANWHILE: Meanwhile[] = [
  { name: 'typed', does: typed },
  { name: 'typed and undone', does: undone },
  { name: 'the room met', does: (one, room) => one.meet(room, 3) },
  {
    name: 'typed, then the room met',
    does: (one, room) => {
      typed(one)
      return one.meet(room, 3)
    },
  },
]
describe('a meeting judged off this thread', () => {
  test.each(MEANWHILE)('ends as if it began after what came meanwhile: $name', async ({ does }) => {
    const wrong: unknown[] = []
    let all = 0
    for (const first of changed(BASE, 'far')) {
      for (const then of new Set([BASE, ...changed(first, 'room')])) {
        const peer = new Peer(START)
        const [update, room] = [peer.says(first), peer.says(then)]
        for (const local of changed(BASE, 'mine')) {
          all++
          const [apart, after] = [here(local), here(local)]
          let out = false
          apart.world.classify = async (one) => {
            const judged = await inline(one)
            if (!out) {
              out = true
              await does(apart, room)
            }
            return judged
          }
          await apart.meet(update, 2)
          await does(after, room)
          await after.meet(update, 2)
          const [got, owed] = [apart.state(), after.state()]
          if (JSON.stringify(got) !== JSON.stringify(owed)) wrong.push({ local, first, then, got, owed })
        }
      }
    }
    expect(all).toBeGreaterThan(200)
    expect([wrong.length, ...wrong.slice(0, 3)]).toEqual([0])
  })
  test.each<Meanwhile>([
    { name: 'waits for an answer', does: (one) => one.holds() },
    { name: 'began again from the account', does: ({ doc }) => doc.restart(seedUpdate('n', 2, BASE), 1, 2, 4) },
    { name: 'is no longer kept', does: (one) => one.goes() },
  ])('leaves a note alone that meanwhile $name', async ({ does }) => {
    const one = here('mine one two three\n')
    const update = new Peer(START).says('one two three far\n')
    let left: unknown
    one.world.classify = async (judging) => {
      does(one, update)
      left = one.state()
      return await inline(judging)
    }
    expect(await one.meet(update, 2)).toBe('held')
    expect(one.state()).toEqual(left)
  })
})

import { describe, expect, test } from 'vitest'
import { inboxChangeOf, inboxStamp, InboxWriter, mergedInbox, MOST_INBOX_BYTES, newer } from './inbox'

describe('an inbox stamp', () => {
  test('sorts by time, then by count, then by device, as text', () => {
    const stamps = [
      inboxStamp(2_000, 0, 'b'),
      inboxStamp(1_000, 9, 'a'),
      inboxStamp(1_000, 10, 'a'),
      inboxStamp(2_000, 0, 'a'),
    ]
    expect([...stamps].sort()).toEqual([stamps[1], stamps[2], stamps[3], stamps[0]])
    expect(newer(stamps[0], stamps[3])).toBe(true)
    expect(newer(undefined, stamps[3])).toBe(false)
    expect(newer(stamps[3], undefined)).toBe(true)
  })
  test('is read back by the wire', () => {
    const stamp = inboxStamp(Date.UTC(2026, 10, 7), 3, 'laptop-1')
    expect(inboxChangeOf({ id: 'a', fields: { text: 'x' }, stamps: { text: stamp } })).not.toBeNull()
  })
})
test('two writers never make the same stamp, and what a person did ranks above a mend of the same instant', () => {
  const [one, other] = [new InboxWriter(() => 1_000), new InboxWriter(() => 1_000)]
  const held = inboxStamp(1_000, 0, 'x')
  const mends = [one, one, other].map((writer) => writer.stamp([held], true))
  const said = [one, one, other].map((writer) => writer.stamp([held]))
  expect(new Set([...mends, ...said]).size).toBe(6)
  expect([...mends, ...said].sort().slice(0, 3)).toEqual([...mends].sort())
  for (const stamp of mends)
    expect(inboxChangeOf({ id: 'a', fields: { text: 'x' }, stamps: { text: stamp } })).not.toBeNull()
})
test('a day and done carry one stamp when a tick or its mend wrote them, and never when a person did', () => {
  const writer = new InboxWriter(() => 1_000)
  const fields = { deadline: '2026-11-14', done: false, doneAt: null }
  const stamped = (['tick', 'mend', 'change'] as const).map((by) => writer[by](null, 'a', fields).stamps)
  expect(stamped.map(({ deadline, done }) => deadline === done)).toEqual([true, true, false])
  expect(stamped.every(({ done, doneAt }) => done === doneAt)).toBe(true)
})
describe('merging a change into a to-do', () => {
  test('takes each field whose stamp is later and says whether anything changed', () => {
    const held = {
      fields: { text: 'a', due: '1' },
      stamps: { text: inboxStamp(5, 0, 'x'), due: inboxStamp(1, 0, 'x') },
    }
    const merged = mergedInbox(held, {
      id: 'a',
      fields: { text: 'b', due: '2' },
      stamps: { text: inboxStamp(3, 0, 'y'), due: inboxStamp(3, 0, 'y') },
    })
    expect(merged.fields).toEqual({ text: 'a', due: '2' })
    expect(merged.changed).toBe(true)
    const late = { id: 'a', fields: { due: '9' }, stamps: { due: inboxStamp(2, 0, 'z') } }
    expect(mergedInbox(merged, late).changed).toBe(false)
  })
  test('keeps the words of both when the change says what it started from, under a later stamp than either, and once', () => {
    const heldAs = (key: string, words: string, at = 5) => ({
      fields: { [key]: words },
      stamps: { [key]: inboxStamp(at, 0, 'x') },
    })
    const change = (key: string, base: string, words: string, at = 3) => ({
      ...{ id: 'a', fields: { [key]: words }, stamps: { [key]: inboxStamp(at, 7, 'y') } },
      base: { [key]: base },
    })
    for (const at of [3, 5, 9]) {
      const sent = change('description', 'Pack', 'Pack the tent', at)
      const both = mergedInbox(heldAs('description', 'Pack\nand the map'), sent)
      expect(both.fields).toEqual({ description: 'Pack the tent\nand the map' })
      expect(newer(both.stamps.description, inboxStamp(Math.max(at, 5), 9, 'z'))).toBe(true)
      expect(mergedInbox(both, sent).changed).toBe(false)
    }
    const titled = mergedInbox(heldAs('title', 'Call Ben'), change('title', 'Mail', 'Write to Ann'))
    expect(titled.fields).toEqual({ title: 'Write to Ann Call Ben' })
    const cleared = mergedInbox(heldAs('description', ''), change('description', 'Pack', 'Pack', 9))
    expect(cleared.fields).toEqual({ description: '' })
    const halves = mergedInbox(heldAs('title', 'Call'), change('title', 'Call Ann', 'Ann'))
    expect(halves.fields).toEqual({ title: 'Ann' })
    const long = (letter: string) => `${letter} `.repeat(MOST_INBOX_BYTES / 3)
    const tooLong = mergedInbox(heldAs('description', long('a')), change('description', '', long('b'), 9))
    expect(tooLong.fields).toEqual({ description: long('b') })
  })
  test('ends the same in whatever order the changes come, also when two carry one stamp', () => {
    const values = ['a', 'b', null, 3, ['x']]
    const changes = values.flatMap((text) =>
      [1, 2].map((at) => ({ id: 'a', fields: { text }, stamps: { text: inboxStamp(at, 0, 'x') } })),
    )
    const ends = changes.map((_, from) => {
      const { fields } =
        [...changes.slice(from), ...changes.slice(0, from)].reduce<Parameters<typeof mergedInbox>[0]>(
          mergedInbox,
          null,
        ) ?? {}
      return JSON.stringify(fields)
    })
    expect(new Set(ends).size).toBe(1)
  })
})

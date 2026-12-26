import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'
import { newShare, recorded, type Share } from '../../platform/src/api'
import { type Draft, loadSlots, loadUnwritten, loadWritten } from '../src/api'

vi.stubGlobal('localStorage', memoryStorage())
const { goesDown, keysLeft, leftSession, ownSession, sharesHeld, takenAs, writeSession } = await loadWritten()
const { cameBack } = await loadUnwritten()
const { sessionOf } = await loadSlots()
const STEPS = ['type', 'record', 'save'] as const
const line = '- a line that is long enough\n'
const texts = ['', ' x', ' x y', ' x', ' x z z', ' x z'].map((typed) => `- buy milk${typed}\n${line}`)
const runs = (long: number): (typeof STEPS)[number][][] =>
  long ? [[], ...runs(long - 1).flatMap((run) => STEPS.map((step) => [...run, step]))] : [[]]

test('before the first session of a start, only a note the last one named gets a row', async () => {
  const [key, known, other] = [sessionOf(0), newShare(), newShare()] as const
  const draft = (share: Share) => ({ kind: 'note' as const, path: '/a.md', name: 'a.md', dirty: true, share })
  localStorage.setItem(key, JSON.stringify({ tabs: [{ ...draft(known), doc: 'older', dirty: true }] }))
  await ownSession(key)
  for (const share of [known, other]) await goesDown(key, { ...draft(share), doc: 'newer' })
  expect(await sharesHeld()).not.toContain(other)
  expect((await leftSession(key)).session).toMatchObject({ tabs: [{ share: known, doc: 'newer' }] })
  localStorage.removeItem(key)
})
test('a stop between any two steps of typing, recording and saving leaves the last words that stood, on a disk whose list of tabs is current, one behind or from before the note was open', async () => {
  const stops = runs(6).filter((run) => run.filter((step) => step === 'type').length < texts.length)
  for (const [at, run] of stops.entries()) {
    const [key, share] = [sessionOf(at + 1), newShare()] as const
    const now = { typed: 0, stood: 0, file: 0, known: 0, going: 0, step: 0 }
    const text = (which: number) => texts[which] ?? ''
    const draft = (): Draft & { share: Share } => ({
      ...{ kind: 'note', path: '/a.md', name: 'a.md', cursor: 0, scroll: 0, share },
      ...(now.typed === now.known && now.step < 2
        ? { doc: '', dirty: false }
        : { doc: text(now.typed), dirty: true, base: text(now.known), next: now.step < 2 ? [] : [text(now.going)] }),
    })
    const saves = [
      () => ((now.going = now.typed), (now.step = 1)),
      () => ((now.step = 2), goesDown(key, draft())),
      () => ((now.file = now.going), (now.step = 3)),
      () => ((now.known = now.going), (now.step = 0)),
    ]
    let [older, newer] = ['', '']
    const steps = {
      type: () => (now.typed += 1),
      record: async () => {
        await writeSession(key, { tabs: [draft()] })
        await keysLeft(0)
        now.stood = now.typed
        ;[older, newer] = [newer, localStorage.getItem(key) ?? '']
      },
      save: () => saves[now.step]?.(),
    }
    await writeSession(key, { tabs: [] })
    const before = localStorage.getItem(key) ?? ''
    await steps.record()
    for (const step of run) await steps[step]()
    for (const session of [before, older, newer].filter(Boolean)) {
      localStorage.setItem(key, session)
      const { session: kept, lost } = await leftSession(key)
      const { tabs } = kept as { tabs: Draft[] }
      const back = await Promise.all(
        ([...tabs, ...lost] as (Draft & { path: string })[]).map((left) =>
          cameBack(left, {
            shown: true,
            read: () => Promise.resolve(text(now.file)),
            versionKept: () => Promise.resolve(true),
            spaceOf: () => null,
            gone: () => Promise.resolve(null),
          }).then(({ text: words }) => (left.dirty ? words : text(now.file))),
        ),
      )
      const least = Math.max(now.stood, now.file)
      expect(texts.slice(least, now.typed + 1), run.join(' ')).toContain(back[0] ?? text(now.file))
      expect(back.length, run.join(' ')).toBeLessThan(2)
    }
    await (await leftSession(key)).taken(await recorded())
    localStorage.removeItem(key)
  }
})
test('words that went down before any session with them landed are owed', async () => {
  const [key, share] = [sessionOf(10_000), newShare()] as const
  const draft = {
    kind: 'note' as const,
    path: '/a.md',
    name: 'a.md',
    dirty: true,
    share,
    doc: 'typed',
    base: '',
    seenIn: 'disk',
  }
  await writeSession(key, { tabs: [] })
  await keysLeft(0)
  const before = localStorage.getItem(key) ?? ''
  const never = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(() => {
    throw new DOMException('the app ended here')
  })
  void writeSession(key, { tabs: [draft] })
  void goesDown(key, draft)
  void writeSession(key, { tabs: [draft] })
  await keysLeft(0)
  localStorage.setItem(key, before)
  expect((await leftSession(key)).lost).toMatchObject([{ share, doc: 'typed', base: '', seenIn: 'disk' }])
  never.mockRestore()
  await writeSession(key, { tabs: [{ ...draft, doc: 'typed on' }] })
  await keysLeft(0)
  localStorage.setItem(key, before)
  expect((await leftSession(key)).lost).toMatchObject([{ share, doc: 'typed on', base: '', seenIn: 'disk' }])
})
test('of two sessions with the same words only the later finds them held, so that two windows never both leave them', async () => {
  const draft = { kind: 'note' as const, path: null, name: 'a', dirty: true, share: newShare(), doc: 'typed' }
  const [one, other] = [sessionOf(20_001), sessionOf(20_002)]
  for (const key of [one, other]) localStorage.setItem(key, JSON.stringify({ tabs: [draft] }))
  expect(await sharesHeld(one)).not.toContain(takenAs(draft))
  expect(await sharesHeld(other)).toContain(takenAs(draft))
  for (const key of [one, other]) localStorage.removeItem(key)
})

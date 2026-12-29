import { afterEach, expect, test } from 'vitest'
import type { Read } from '@orden/contracts'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { tableHeard } from '../../../../test/effects/settle'
import { heldEach } from '../../file-ops/src/api'
import { folderOf, nameOf } from '../../platform/src/api'
import { firstPass, form, type FreshDevice, freshDevice } from '../test/sim-device'

const [NOTE, WORDS, OTHER] = ['Work/Note.md', 'mk27z', 'Work/Other.md']
const full = (device: FreshDevice, path: string) => `${device.space().row.root}/${path}`
const inside = (device: FreshDevice, path: string) => path.slice(full(device, '').length)
const isAway = (device: FreshDevice, at: string) => device.engine.entryAt(at)?.local_path === ''
const goes = (device: FreshDevice, from: string, to: string) => {
  const away = isAway(device, from)
  return device.engine.moving(from, to, () => (away ? device.engine.core.commit() : device.disk.move(from, to)))
}
async function bins(device: FreshDevice, at: string) {
  const away = isAway(device, at)
  await device.engine.removing(at, async () => {
    await (away ? device.engine.core.commit() : device.disk.remove(at))
    return NOTE
  })
}
afterEach(() => {
  form.few = false
})
async function passes(...devices: FreshDevice[]) {
  for (let round = 0; round < 4; round += 1) for (const one of devices) await one.engine.pass('sim')
}
const ELSEWHERE = {
  'renames the note': (one: FreshDevice) => goes(one, full(one, NOTE), full(one, 'Work/Theirs.md')),
  'moves the note': (one: FreshDevice) => goes(one, full(one, NOTE), full(one, 'Other/Note.md')),
  'renames its folder': (one: FreshDevice) => goes(one, full(one, 'Work'), full(one, 'Old')),
  'renames the other folder': (one: FreshDevice) => goes(one, full(one, 'Into'), full(one, 'Onto')),
  'gives its name to another note': async (one: FreshDevice) => {
    await goes(one, full(one, NOTE), full(one, 'Work/Theirs.md'))
    await goes(one, full(one, OTHER), full(one, NOTE))
  },
  'deletes its folder': (one: FreshDevice) => bins(one, full(one, 'Work')),
  'deletes the note': (one: FreshDevice) => bins(one, full(one, NOTE)),
}
type Where = () => string | null
interface Shown {
  note: Where
  work: Where
  into: Where
}
const HERE = {
  rename: ({ engine }: FreshDevice, { note }: Shown, move: typeof goes, here: FreshDevice) =>
    engine.holding(note, (at) => move(here, at, `${folderOf(at)}/Mine.md`)),
  move: ({ engine }: FreshDevice, { note, into }: Shown, move: typeof goes, here: FreshDevice) =>
    engine.holding(into, (folder) => engine.holding(note, (at) => move(here, at, `${folder}/${nameOf(at)}`))),
  'move by the paths of before': (_: FreshDevice, __: Shown, move: typeof goes, here: FreshDevice) =>
    move(here, full(here, NOTE), full(here, 'Into/Note.md')),
  'trash by the path of before': (_: FreshDevice, __: Shown, ___: typeof goes, here: FreshDevice) =>
    bins(here, full(here, NOTE)),
  trash: ({ engine }: FreshDevice, { note }: Shown, _: typeof goes, here: FreshDevice) =>
    engine.holding(note, (at) => bins(here, at)),
  restore: ({ engine }: FreshDevice, { note }: Shown, _: typeof goes, here: FreshDevice) =>
    engine.holding(note, async (at) => {
      expect(folderOf(at)).not.toBe(full(here, '').slice(0, -1))
      await engine.making(at, () => here.disk.typed(at, WORDS))
      expect(await engine.restored(at, NOTE)).toBe(true)
    }),
  'rename the folder': ({ engine }: FreshDevice, { work }: Shown, move: typeof goes, here: FreshDevice) =>
    engine.holding(work, (at) => move(here, at, `${folderOf(at)}/Mine`)),
  'rename the note and its folder at once': async (
    { engine }: FreshDevice,
    { note, work }: Shown,
    move: typeof goes,
    here: FreshDevice,
  ) => {
    const acts = [
      engine.holding(note, (at) => move(here, at, `${folderOf(at)}/Mine.md`)),
      engine.holding(work, (at) => move(here, at, `${folderOf(at)}/Mine`)),
    ]
    const told = await Promise.allSettled(acts)
    if (told.some(({ status }) => status === 'rejected')) throw new Error(told.map(({ status }) => status).join(' '))
  },
}
type Act = keyof typeof HERE
type Theirs = keyof typeof ELSEWHERE
async function crossed(act: Act, theirs: Theirs, personFirst: boolean, whole: boolean, gap: number) {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const [here, there] = [await freshDevice(account, 'here'), await freshDevice(account, 'there')]
  for (const one of [here, there]) {
    await firstPass(one.engine.core, one.space(), null)
    await one.engine.pass('sim')
  }
  for (const folder of ['Work', 'Into', 'Other']) {
    await there.disk.mkdir(full(there, folder))
    await there.engine.created(full(there, folder), true)
  }
  for (const [path, words] of [
    [NOTE, WORDS],
    [OTHER, 'mk28z'],
  ] as const) {
    await there.disk.typed(full(there, path), words)
    await there.engine.created(full(there, path), false, words)
  }
  await passes(there, here)
  expect(isAway(here, full(here, NOTE))).toBe(form.few)
  const idAt = (path: string) => here.engine.entryAt(full(here, path))?.id ?? ''
  const [note, other, work, into] = [idAt(NOTE), idAt(OTHER), idAt('Work'), idAt('Into')]
  let aimed = note
  await ELSEWHERE[theirs](there)
  await passes(there)
  if (act === 'restore') await bins(here, full(here, NOTE))
  const shown = new Map<string, string | undefined>([NOTE, 'Work', 'Into'].map((path) => [path, full(here, path)]))
  const where = (path: string) => () => shown.get(path) ?? null
  let [calls, acting, passing]: [number, Promise<unknown> | null, Promise<unknown> | null] = [0, null, null]
  const person = () => {
    if (!acting && act.includes('of before')) aimed = idAt(NOTE) || other
    acting ??= HERE[act](here, { note: where(NOTE), work: where('Work'), into: where('Into') }, goes, here).then(
      () => 'done',
      String,
    )
    return acting
  }
  const sync = () => (passing ??= here.engine.pass('sim'))
  const [first, second] = personFirst ? [person, sync] : [sync, person]
  const steps = async () => {
    calls += 1
    if (calls !== gap) return
    void second()
    if (whole) await tableHeard()
  }
  const told = (from: string, to?: string) => {
    for (const [name, at] of shown)
      if (at && `${at}/`.startsWith(`${from}/`)) shown.set(name, to && `${to}${at.slice(from.length)}`)
  }
  const { disk } = here
  const [move, remove, rmdir, typed] = [
    disk.move.bind(disk),
    disk.remove.bind(disk),
    disk.rmdir.bind(disk),
    disk.typed.bind(disk),
  ]
  const folderStands = (path: string) => {
    if (theirs !== 'deletes its folder' && !here.disk.folderAt(folderOf(path))) throw new Error(`no folder for ${path}`)
  }
  disk.typed = async (path: string, text: string) => {
    folderStands(path)
    await typed(path, text)
    await steps()
  }
  disk.move = async (from: string, to: string) => {
    folderStands(to)
    await move(from, to)
    await steps()
    told(from, to)
    await steps()
  }
  disk.rmdir = async (path: string) => {
    await rmdir(path)
    await steps()
    told(path)
    await steps()
  }
  disk.remove = async (path: string, was?: Read) => {
    await remove(path, was)
    await steps()
    told(path)
    await steps()
  }
  const hook = (on: object, name: string) => {
    const plain = (on as Record<string, (...asked: unknown[]) => Promise<unknown>>)[name]?.bind(on)
    const stepped = async (...asked: unknown[]) => {
      const said = await plain?.(...asked)
      await steps()
      return said
    }
    Object.assign(on, { [name]: stepped })
  }
  for (const name of ['look', 'lies', 'folder', 'holds', 'write']) if (name in here.disk) hook(here.disk, name)
  hook(here.engine.core, 'commit')
  await first()
  await second()
  const said = String(await person())
  const refused = form.few && !personFirst && said.startsWith('ChangedSince')
  await passes(here, there)
  const { entries } = await account.view()
  const paths = [here, there].map((one) =>
    [...one.disk.files].filter(([, text]) => text.includes(WORDS)).map(([path]) => inside(one, path)),
  )
  const rows = [here, there].map((one) => {
    const row = one.space().entries.get(note)
    return one.engine.isLive(note) && row ? [row.local_path || one.space().placeOf(note)] : []
  })
  const entry = (id: string) => entries.find((one) => one.id === id)
  const wish = {
    rename: () => entry(note)?.name === 'Mine.md',
    move: () => entry(note)?.parent === into,
    'move by the paths of before': () =>
      said !== 'done' || ['Into', 'Onto'].includes(entry(entry(aimed)?.parent ?? '')?.name ?? ''),
    'trash by the path of before': () => said !== 'done' || !entry(aimed) || theirs === 'moves the note',
    trash: () => !entry(note) || theirs === 'moves the note',
    restore: () => !!entry(note),
    'rename the folder': () => entry(work)?.name === 'Mine',
    'rename the note and its folder at once': () =>
      (said.startsWith('Error: rejected') || entry(note)?.name === 'Mine.md') &&
      (said.endsWith('rejected') || entry(work)?.name === 'Mine'),
  }[act]
  const spared =
    theirs.startsWith('deletes') ||
    [note, other].every((id) => id === aimed || (entry(id) && entry(id)?.parent !== into))
  const lost = theirs.startsWith('deletes') && !entry(note)
  return {
    calls,
    said: { gap, said, paths: paths.slice(form.few ? 1 : 0), wish: lost || (spared && (refused || wish())) },
    wanted: {
      gap,
      said: refused || MAY_FAIL.includes(act) ? said : 'done',
      paths: rows.slice(form.few ? 1 : 0),
      wish: true,
    },
    rows,
  }
}
const MAY_FAIL: Act[] = [
  'move by the paths of before',
  'trash by the path of before',
  'rename the note and its folder at once',
]
const cases = [false, true].flatMap((few) =>
  (Object.keys(HERE) as Act[]).flatMap((act) =>
    (Object.keys(ELSEWHERE) as Theirs[])
      .filter((theirs) => act !== 'restore' || !(few || theirs.startsWith('gives')))
      .filter((theirs) => !(few && theirs.startsWith('gives')) || act.includes('of before'))
      .map((theirs) => [act, theirs, few] as const),
  ),
)
test.each(cases)(
  'a person who does this: %s, while sync hears that another device %s, gets it done to the one file of the note (not fetched yet: %s) (lxorb/orden-issues#3327)',
  async (act, theirs, few) => {
    form.few = few
    for (const [personFirst, whole] of [
      [true, true],
      [true, false],
      [false, true],
      [false, false],
    ] as const) {
      if (few && !whole) continue
      for (let gap = 0, calls = 1; gap <= calls; gap += 1) {
        const one = await crossed(act, theirs, personFirst, whole, gap)
        calls = one.calls
        expect({ personFirst, whole, ...one.said }).toEqual({ personFirst, whole, ...one.wanted })
        expect(one.rows[0]).toEqual(one.rows[1])
      }
    }
  },
)
async function twoNotes() {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const [here, there] = [await freshDevice(account, 'here'), await freshDevice(account, 'there')]
  for (const one of [here, there]) await firstPass(one.engine.core, one.space(), null)
  for (const path of ['Note.md', 'Other.md']) {
    await there.disk.typed(full(there, path), WORDS)
    await there.engine.created(full(there, path), false, WORDS)
  }
  await passes(there, here)
  const rows = ['Note.md', 'Other.md'].map((path) => here.engine.entryAt(full(here, path))?.id ?? '')
  const renames = async () => {
    for (const path of ['Note.md', 'Other.md']) await goes(there, full(there, path), full(there, `Their ${path}`))
    await passes(there)
  }
  const lies = () =>
    [...here.disk.files.keys()].map((path) => inside(here, path)).filter((one) => /Note|Other/.test(one))
  return { here, rows, renames, lies }
}
test('two acts that hold the same rows in opposite order both go on, each with one while it asks for the other, and sync lands afterwards (lxorb/orden-issues#3337)', async () => {
  const { here, rows, renames, lies } = await twoNotes()
  await renames()
  let first = 0
  let met: () => void = () => undefined
  const both = new Promise<void>((done) => (met = done))
  const ran: (readonly (string | null)[])[] = []
  const act = (ids: readonly string[]) => {
    const holds = (where: () => string | null, run: (at: string) => Promise<void>) =>
      here.engine.holding(where, async (at) => {
        first += 1
        if (first === 2) met()
        await both
        await run(at)
      })
    const wheres = ids.map((id) => () => here.engine.placeOf(id))
    return heldEach(holds, wheres, (ats) => Promise.resolve(void ran.push(ats)))
  }
  await Promise.all([act(rows), act([...rows].reverse()), here.engine.pass('sim')])
  const [note, other] = [full(here, 'Note.md'), full(here, 'Other.md')]
  expect(ran).toHaveLength(2)
  expect(ran).toEqual(
    expect.arrayContaining([
      [note, other],
      [other, note],
    ]),
  )
  await passes(here)
  expect(lies().sort()).toEqual(['Their Note.md', 'Their Other.md'])
})
test('an act holds any number of rows, also when nobody else is asked for them (lxorb/orden-issues#3374)', async () => {
  const paths = Array.from({ length: 20_000 }, (_, at) => (at % 3 ? `/s/${at}.md` : null))
  const wheres = paths.map((path) => () => path)
  const holds = async (where: () => string | null, run: (at: string) => Promise<void>) => {
    const at = where()
    if (at !== null) await run(at)
  }
  let had: readonly (string | null)[] = []
  await heldEach(holds, wheres, async (ats) => {
    had = ats
  })
  expect(had).toEqual(paths)
})
test('sync moves no row of an act while the act runs, and all it put off when the last of them is let go (lxorb/orden-issues#3337)', async () => {
  const { here, rows, renames, lies } = await twoNotes()
  const seen: string[][] = []
  const looks = () => seen.push(lies().sort())
  const holds = (where: () => string | null, run: (at: string) => Promise<void>) =>
    here.engine.holding(where, (at) => run(at)).finally(looks)
  const wheres = rows.map((id) => () => here.engine.placeOf(id))
  await heldEach(holds, wheres, async () => {
    await renames()
    await passes(here)
    looks()
  })
  const [held, left] = [
    ['Note.md', 'Other.md'],
    ['Their Note.md', 'Their Other.md'],
  ]
  expect(seen).toEqual([held, held, left])
})

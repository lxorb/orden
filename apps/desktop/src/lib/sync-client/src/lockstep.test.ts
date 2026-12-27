import { freePath } from '@orden/markdown/paths'
import { TEXT } from '@orden/rooms'
import {
  type FeedItem,
  frame,
  hash32,
  nameKey,
  type OpsResponse,
  type PullResponse,
  type PushResponse,
  textops,
  unframe,
} from '@orden/sync-core'
import {
  act,
  CALM,
  type Link,
  lockstep,
  type Options,
  pass,
  saidOf,
  settle,
  simulate,
  type Step,
} from '@orden/sync-core/sim'
import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { beside, EITHER_WAY, engine, KNOWN, otherDice } from '../test/beside'
import { EngineDevice, skewedDevice, typedOver } from '../test/sim-device'
import { type Core, type Ports, SteppedDevice } from '../test/stepped-device'
import { HERE } from './docs'
import { MemoryDisk } from './memory-disk'

type Device = Options['device']
test.each(['words', 'tree', 'order'] as const)(
  'the engine beside itself, %s: no step tells them apart',
  async (mix) => {
    const old = { ...engine, mix }
    expect(await beside({ old, now: old }, 1, 2)).toEqual({ said: '', ended: {} })
    const { said } = await beside({ old, now: { ...otherDice, mix }, known: EITHER_WAY, onlyWhole: true }, 3, 2)
    expect(said).toBe('')
  },
)
const broken =
  (breaks: (device: EngineDevice) => void): Device =>
  (...given) => {
    const device = new EngineDevice(...given)
    breaks(device)
    return device
  }
const FAULTS: [string, Omit<Options, 'seed'>][] = [
  ['an account that deletes unseen words', { device: skewedDevice, plant: 'delete-without-seen' }],
  [
    'a disk that says it wrote and did not',
    {
      device: broken(({ disk }) => {
        const write = disk.write.bind(disk)
        disk.write = (path, text, was) =>
          hash32(text) % 5 ? write(path, text, was) : Promise.resolve({ kind: 'text', text })
      }),
    },
  ],
  [
    'an engine that is not told what another program wrote',
    {
      device: broken((device) => {
        const act = device.act.bind(device)
        device.act = async (action) => {
          const engine = action.t === 'edit-file' ? await device.engineNow() : null
          if (engine) engine.foreign = () => Promise.resolve()
          return act(action)
        }
      }),
    },
  ],
  [
    'a store that forgets what waits to be sent',
    {
      device: broken(({ store }) => {
        const open = store.open.bind(store)
        store.open = () => {
          const opened = open()
          return { ...opened, write: (changes) => opened.write(changes.filter(({ table }) => table !== 'outbox')) }
        }
      }),
    },
  ],
  [
    'an engine that types every word twice',
    {
      device: broken((device) => {
        const act = device.act.bind(device)
        device.act = (action) =>
          act(action.t === 'type' ? { ...action, words: `${action.words} ${action.words}` } : action)
      }),
    },
  ],
  [
    'an engine that puts one typed word in five at the end of the note',
    {
      device: broken((device) => {
        const act = device.act.bind(device)
        device.act = (action) =>
          act(action.t === 'type' && hash32(action.words) % 5 === 0 ? { ...action, at: 1 } : action)
      }),
    },
  ],
  [
    'an engine that leaves out one typed word in seven',
    {
      device: broken((device) => {
        const act = device.act.bind(device)
        device.act = (action) =>
          action.t === 'type' && hash32(action.words) % 7 === 0 ? Promise.resolve() : act(action)
      }),
    },
  ],
  [
    'an engine with which a deleted note is still there',
    {
      device: broken((device) => {
        const act = device.act.bind(device)
        device.act = (action) => (action.t === 'delete' ? Promise.resolve() : act(action))
      }),
    },
  ],
  [
    'an engine that arranges rows from the wrong end',
    {
      mix: 'order',
      device: broken((device) => {
        const act = device.act.bind(device)
        device.act = (action) => act(action.t === 'place' ? { ...action, at: 1 - action.at } : action)
      }),
    },
  ],
]
async function firstFound(now: Omit<Options, 'seed'>) {
  const few = {
    devices: 2,
    mix: now.mix ?? 'words',
    acts: ['type', 'edit-file', 'create', 'delete', 'place', 'save'],
  } as const
  const pair = { old: { ...engine, ...few }, now: { ...now, ...few }, known: KNOWN, onlyWhole: true }
  for (let seed = 1; seed < 60; seed++) {
    const verdict = await lockstep(pair, seed, 30)
    if (verdict.found) return verdict
  }
  throw new Error('60 walks did not find it')
}
test.each(FAULTS)('%s is told from the engine, in a few steps', async (_, now) => {
  const verdict = await firstFound(now)
  expect(verdict.script.length, saidOf(verdict)).toBeLessThan(9)
})
type Toy = Record<string, { words: string; sent: string | null }>
type ToyEvent = { t: 'wrote' | 'sent'; at: string; words: string } | { t: 'bell' }
type ToyEffect = { t: 'keep'; notes: Toy } | { t: 'file' | 'send'; at: string; words: string }
const TOY: Core<Toy, ToyEvent, ToyEffect> = {
  step(state, event) {
    if (event.t === 'bell') {
      const owed = Object.entries(state).filter(([, { words, sent }]) => words !== sent)
      return { state, effects: owed.map(([at, { words }]) => ({ t: 'send', at, words })) }
    }
    const { t, at, words } = event
    const was = state[at] ?? { words, sent: null }
    const notes = { ...state, [at]: t === 'sent' ? { ...was, sent: words } : { ...was, words } }
    return {
      state: notes,
      effects: [{ t: 'keep', notes }, ...(t === 'wrote' ? [{ t: 'file' as const, at, words }] : [])],
    }
  },
}
async function sentTo(link: Link, name: string, words: string): Promise<boolean> {
  const ask = async <T>(...[route, body]: [Parameters<Link>[0], Parameters<typeof frame>[0]]): Promise<T | null> => {
    const reply = await link(route, frame(body))
    return reply && (unframe(reply) as T)
  }
  const made = `t${String(hash32(name))}`
  const feed = await ask<{ items: FeedItem[]; cursor: number }>('feed', { since: 0 })
  if (!feed) return false
  const known = feed.items.find((one) => one.name === name)
  const op = { t: 'create', op: made, id: made, kind: 'note', parent: null, name, seen: feed.cursor }
  if (!known && !(await ask<OpsResponse>('ops', { ops: [op] }))) return false
  const id = known?.id ?? made
  const doc = new Y.Doc()
  const held = (await ask<PullResponse>('pull', { docs: [{ id, epoch: 1, sv: Y.encodeStateVector(doc) }] }))?.docs[0]
  if (!held || !('update' in held)) return false
  Y.applyUpdateV2(doc, held.update)
  const base = Y.encodeStateVector(doc)
  textops(doc.getText(TEXT), doc.getText(TEXT).toJSON(), words, HERE)
  const update = Y.encodeStateAsUpdateV2(doc, base)
  const push = `${id}-${String(held.seq)}-${String(hash32(words))}`
  const told = await ask<PushResponse>('push', { docs: [{ id, push, epoch: 1, seq: held.seq, base, update, at: 0 }] })
  return !!told?.docs[0] && 'ok' in told.docs[0]
}
const toyPorts = (root: string): Ports<Toy, Toy, ToyEvent, ToyEffect> => ({
  boot: (kept) => kept,
  due: () => [{ t: 'bell' }],
  answered: () => [],
  heard: (state, action) => {
    const wrote = (at: string, words: string) => Promise.resolve([{ t: 'wrote' as const, at, words }])
    if ('note' in action && action.t !== 'edit-file') {
      const at = String(action.note)
      return wrote(at, typedOver(state[at]?.words ?? '', action))
    }
    if (action.t === 'append-day' && state[action.name]?.words)
      return wrote(action.name, `${state[action.name]?.words ?? ''}\n${action.words}`)
    if (action.t !== 'create' && action.t !== 'append-day') return Promise.resolve([])
    const taken = (path: string) => Object.keys(state).some((one) => nameKey(one) === nameKey(path))
    return wrote(
      action.name in state && action.t === 'append-day' ? action.name : freePath(action.name, taken),
      action.words,
    )
  },
  does: async (effect, { disk, link, keep }) => {
    if (effect.t === 'keep') keep(effect.notes)
    else if (effect.t === 'file') await disk.typed(`${root}/${effect.at}`, effect.words)
    else if (await sentTo(link, effect.at, effect.words)) return [{ ...effect, t: 'sent' }]
    return []
  },
  shows: (state) => ({
    view: {
      entries: Object.keys(state).map((name) => ({ id: name, kind: 'note', parent: null, name })),
      texts: Object.fromEntries(Object.entries(state).map(([at, { words }]) => [at, words])),
    },
    owes: Object.keys(state).filter((at) => state[at]?.words !== state[at]?.sent),
    held: [],
  }),
})
const toy =
  (core: typeof TOY): Device =>
  (id, _clock, _random, seeded) => {
    const [root, disk] = [`/toy/${id}`, new MemoryDisk('mac')]
    const kept = Object.fromEntries(seeded.map(({ name, text }) => [name, { words: text, sent: text }]))
    for (const { name, text } of seeded) disk.files.set(`${root}/${name}`, text)
    return new SteppedDevice(id, root, core, toyPorts(root), disk, kept)
  }
const alone = { devices: 1, acts: ['type', 'cut', 'create', 'append-day', 'save'] } as const
test('a core of one step function runs beside the engine on the same disk and account', async () => {
  const old = { ...engine, ...alone }
  const pair = { old, now: { device: toy(TOY), ...alone }, known: KNOWN, onlyWhole: true }
  expect((await beside(pair, 1, 20)).said).toBe('')
  const forgets: typeof TOY = {
    step: (state, event) => TOY.step(state, event.t === 'sent' ? { ...event, t: 'sent', at: 'Plan.md' } : event),
  }
  expect((await beside({ ...pair, now: { device: toy(forgets), ...alone } }, 1, 6)).said).toContain('owes owed')
})
test('today’s engine, named for the comparison: a word typed and not saved is gone after a power cut', async () => {
  const line = { note: 'Line.md', at: 1 / 15 }
  const script: Step[] = [
    act(0, { t: 'create', folder: null, name: line.note, words: 'a b c d e f g h' }),
    pass(0),
    settle,
    act(0, { t: 'type', ...line, words: 'x' }),
    { t: 'crash', device: 0 },
    { t: 'launch', device: 0 },
    pass(0),
    settle,
  ]
  const { account } = await simulate({ seed: 7, devices: 2, faults: CALM, script, ...engine })
  expect(Object.values(account.texts)).toContain('a b c d e f g h')
})

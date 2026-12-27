import { CALM, simulate } from '@orden/sync-core/sim'
import { describe, expect, test, vi } from 'vitest'
import type { Engine } from './engine'
import { type Owing, takeOwed } from './owed'
import { EngineDevice } from '../test/sim-device'

class TwoWindows extends EngineDevice {
  private readonly owing: Owing[] = []
  private async hear(engine: Engine) {
    for (const what of this.owing.splice(0)) {
      await takeOwed(engine, what, async (op) => {
        if (op.op === 'created') {
          await engine.created(op.path, false, (await this.disk.read(op.path)) ?? '')
        }
      })
    }
  }
  override async act(action: Parameters<EngineDevice['act']>[0]) {
    const engine = await this.engineNow()
    if (action.t === 'type' && action.words.startsWith('B-')) {
      const name = action.note === 0 ? 'Plan.md' : 'Log.md'
      const path = `${this.root}/${name}`
      const text = `${(await this.disk.read(path)) ?? ''}\n${action.words}`
      await this.disk.typed(path, text)
      this.owing.push({ kind: 'wrote', path })
      if (engine && !action.words.startsWith('B-unheard')) await this.hear(engine)
      return
    }
    if (action.t === 'create' && action.name.startsWith('B-') && engine) {
      const path = `${this.root}/${action.name}`
      await this.disk.typed(path, action.words)
      const made: Owing = { kind: 'op', op: { op: 'created', path, kind: 'file', root: this.root } }
      this.owing.push(made, made)
      await this.hear(engine)
      return
    }
    await super.act(action)
  }
  override async pass(link: Parameters<EngineDevice['pass']>[0]) {
    const engine = await this.engineNow()
    if (engine) await this.hear(engine)
    await super.pass(link)
  }
}
let made = 0
const run = (script: NonNullable<Parameters<typeof simulate>[0]['script']>) => {
  made = 0
  return simulate({
    seed: 7,
    devices: 2,
    faults: CALM,
    script,
    device: (id, clock, random, seeded) => {
      made += 1
      return made === 1 ? new TwoWindows(id, clock, random, seeded) : new EngineDevice(id, clock, random, seeded)
    },
  })
}
const SETTLE = { t: 'wait', ticks: 40 } as const
describe('one engine across two windows', () => {
  test('a note made in the window with no engine is one note', async () => {
    const report = await run([
      {
        t: 'act',
        device: 0,
        action: { t: 'create', folder: null, name: 'B-New.md', words: 'fresh mk201z' },
      },
      { t: 'pass', device: 0 },
      SETTLE,
      { t: 'pass', device: 1 },
      SETTLE,
    ])
    const named = report.account.entries.map((one) => one.name)
    expect(named.filter((name) => name.startsWith('B-New'))).toEqual(['B-New.md'])
    expect(report.failures).toEqual([])
  })
  test('both windows typing in one note lose nothing and mangle nothing', async () => {
    const report = await run([
      { t: 'act', device: 0, action: { t: 'type', note: 0, at: 0, words: 'A-first mk101z' } },
      { t: 'act', device: 0, action: { t: 'type', note: 0, at: 1, words: 'B-second mk102z' } },
      { t: 'pass', device: 0 },
      SETTLE,
      { t: 'pass', device: 1 },
      SETTLE,
      { t: 'act', device: 0, action: { t: 'type', note: 0, at: 0, words: 'A-third mk103z' } },
      { t: 'act', device: 0, action: { t: 'type', note: 0, at: 1, words: 'B-fourth mk104z' } },
      { t: 'pass', device: 0 },
      SETTLE,
      { t: 'pass', device: 1 },
      SETTLE,
      { t: 'pass', device: 0 },
      SETTLE,
    ])
    const note = report.account.entries.find((one) => one.name === 'Plan.md')
    const text = note ? (report.account.texts[note.id] ?? '') : ''
    for (const words of ['A-first mk101z', 'B-second mk102z', 'A-third mk103z', 'B-fourth mk104z'])
      expect(text).toContain(words)
    expect(report.failures).toEqual([])
    expect(report.held).toBe(0)
  })
  test('a crash of the engine’s window: the next one holds it, and what it owed still lands', async () => {
    const report = await run([
      { t: 'act', device: 0, action: { t: 'type', note: 0, at: 0, words: 'A-before mk301z' } },
      { t: 'pass', device: 0 },
      SETTLE,
      { t: 'act', device: 0, action: { t: 'type', note: 0, at: 1, words: 'B-unheard mk302z' } },
      { t: 'crash', device: 0 },
      { t: 'launch', device: 0 },
      { t: 'pass', device: 0 },
      SETTLE,
      { t: 'pass', device: 1 },
      SETTLE,
    ])
    const note = report.account.entries.find((one) => one.name === 'Plan.md')
    const text = note ? (report.account.texts[note.id] ?? '') : ''
    expect(text).toContain('A-before mk301z')
    expect(text).toContain('B-unheard mk302z')
    expect(report.failures).toEqual([])
  })
})
test('a deletion said late takes away the note it was said of, and not a new one at that path', async () => {
  const engine = (id: string) => ({ foreign: () => Promise.resolve(), entryAt: () => ({ id }), heldAt: () => ({ id }) })
  const op = { op: 'removed', path: '/s/a.md', kind: 'file', root: '/s' } as const
  const follow = vi.fn()
  await takeOwed(engine('new'), { kind: 'op', op, entry: 'old' }, follow)
  expect(follow).not.toHaveBeenCalled()
  await takeOwed(engine('old'), { kind: 'op', op, entry: 'old' }, follow)
  expect(follow).toHaveBeenCalledTimes(1)
})
test('a deletion said late of a file no note held takes no listed note of its name (lxorb/orden-issues#3068)', async () => {
  const engine = { foreign: () => Promise.resolve(), entryAt: () => ({ id: 'listed' }), heldAt: () => null }
  const follow = vi.fn()
  await takeOwed(engine, { kind: 'op', op: { op: 'removed', path: '/s/a.md', kind: 'file', root: '/s' } }, follow)
  expect(follow).not.toHaveBeenCalled()
})

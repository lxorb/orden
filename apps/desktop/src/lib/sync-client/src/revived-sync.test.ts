import { expect, test, vi } from 'vitest'
import { CALM, simulate, type Step } from '@orden/sync-core/sim'
import { EngineDevice } from '../test/sim-device'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const { protection } = await import('../../protect/src/api')
const { calledAlso, landing } = await import('./revived')
const settle: Step = { t: 'wait', ticks: 40 }
test('a locked note deleted here and brought back by an edit elsewhere is locked again', async () => {
  const root = '/sim/d1'
  const note = `${root}/Plan.md`
  protection.set(root, note, 'password')
  const gone: string[] = []
  await simulate({
    seed: 7,
    devices: 2,
    faults: CALM,
    script: [
      { t: 'offline', device: 0 },
      { t: 'act', device: 0, action: { t: 'type', note: 0, at: 0.5, words: 'mk301z' } },
      { t: 'act', device: 1, action: { t: 'delete', target: 0 } },
      { t: 'pass', device: 1 },
      settle,
      { t: 'online', device: 0 },
      { t: 'pass', device: 0 },
      settle,
    ],
    device: (id, clock, random, seeded) => {
      const device = new EngineDevice(id, clock, random, seeded)
      if (id !== 'd1') return device
      let started: Awaited<ReturnType<EngineDevice['engineNow']>> = null
      const tracked = (path: string) => {
        const entry = started?.entryAt(path)
        return entry?.seq == null ? undefined : entry.id
      }
      void device.engineNow().then((live) => {
        if (!live) return
        started = live
        const removing = live.removing.bind(live)
        live.removing = async (path, run) => {
          let back = ''
          await removing(path, async () => {
            const known = tracked(path)
            await run()
            back = 'trash-1'
            if (known) await calledAlso(back, known)
            return back
          })
          await protection.gone(path, root, back)
          gone.push(path)
        }
      })
      const write = device.disk.write.bind(device.disk)
      device.disk.write = async (path, text, was) => {
        const bring = () => write(path, text, was)
        if (device.disk.files.has(path)) return bring()
        const space = [...(started?.core.spaces.values() ?? [])].find((one) => one.row.root === root)
        const coming = [...(space?.doing ?? [])].find(([, one]) => one.t === 'write' && `${root}/${one.to}` === path)
        return landing(path, coming?.[0], root, 's', bring)
      }
      return device
    },
  })
  expect(gone).toEqual([note])
  expect(protection.locked(note)).toBe(true)
  await protection.cameBack(`${root}/Plan 2.md`, root, 'trash-1')
  expect(protection.locked(`${root}/Plan 2.md`)).toBe(true)
})

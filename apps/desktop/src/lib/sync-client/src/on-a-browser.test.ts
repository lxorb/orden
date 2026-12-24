import { CALM, type Options, ownUnsent, roads, simulate, type Step } from '@orden/sync-core/sim'
import { engineDevice, form } from '../test/sim-device'

form.few = true
const run = (script: readonly Step[], faults: Options['faults'] = CALM) =>
  simulate({ seed: 7, devices: 2, faults, script, device: engineDevice })
roads(run)
ownUnsent(run)
await import('./cut-short.test')
await import('./first-meeting.test')
await import('./power-cut.test')
await import('./revived-sync.test')
await import('./two-windows.test')

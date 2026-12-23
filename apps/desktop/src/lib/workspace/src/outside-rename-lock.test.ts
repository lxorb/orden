import { expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'

vi.mock('../../platform/src/tauri', (original) => machine(original))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('./api')
await import('../../workspace-ports')
const { startAcross } = await import('./across')
await startAcross()
const { heardChange } = await import('./outside.svelte')
const { protection } = await import('../../protect/src/api')
test('a locked note renamed outside Orden keeps its lock', async () => {
  disk.reset()
  disk.folders.add('/s')
  disk.files.set('/s/Secret.md', 'diary words\n')
  workspace.changeSpaces(() => [{ id: 'S', name: 's', root: '/s' }])
  workspace.activeSpaceId = 'S'
  await workspace.loadTree()
  protection.set('/s', '/s/Secret.md', 'device')
  expect(protection.agentsMay('/s/Secret.md')).toBe(false)
  disk.files.delete('/s/Secret.md')
  disk.files.set('/s/Open.md', 'diary words\n')
  await heardChange({
    kind: 'renamed',
    from: '/s/Secret.md',
    path: '/s/Open.md',
    size: 1,
    mtime: 1,
    id: null,
    dir: false,
  })
  console.log('ways after outside rename', JSON.stringify(protection.ways('/s')))
  expect(protection.agentsMay('/s/Open.md')).toBe(false)
  expect(protection.ways('/s')).toEqual({ 'Open.md': 'device' })
})

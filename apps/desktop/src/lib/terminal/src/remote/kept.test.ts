import { beforeEach, expect, test, vi } from 'vitest'

const crate = vi.hoisted(() => ({ text: '', full: false, gate: Promise.resolve() }))
vi.mock('../../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../platform/src/api')>()),
  isDesktop: true,
  invoke: async (command: string, args?: { was: unknown; kept: unknown }) => {
    if (command === 'remote_hosts') {
      const kept: unknown = JSON.parse(crate.text)
      await crate.gate
      return { config: ['pi', 'nas', 'build'].map((id) => ({ id, also: [] })), kept, file: null }
    }
    if (crate.full) throw new Error('disk full')
    if (JSON.stringify(args?.was) !== crate.text) throw new Error('changed elsewhere')
    crate.text = JSON.stringify(args?.kept)
    return args?.kept
  },
}))
async function opened() {
  vi.resetModules()
  const { remote } = await import('./hosts.svelte')
  await remote.refresh()
  return remote
}
const NOTHING = { own: [], about: {}, order: [], groups: [] }
const onDisk = (): unknown => JSON.parse(crate.text)
beforeEach(() => {
  crate.text = JSON.stringify(NOTHING)
  crate.full = false
  crate.gate = Promise.resolve()
})
test('a change in one window keeps what another window changed since', async () => {
  const [first, second] = [await opened(), await opened()]
  await first.keep((kept) => ({ ...kept, about: { ...kept.about, pi: { command: 'htop' } } }))
  await second.keep((kept) => ({ ...kept, about: { ...kept.about, nas: { pinned: true } } }))
  await first.keep((kept, hosts) => ({ ...kept, order: hosts.map((one) => one.id).reverse() }))
  const about = { pi: { command: 'htop' }, nas: { pinned: true } }
  expect(onDisk()).toEqual({ ...NOTHING, about, order: ['build', 'nas', 'pi'] })
  expect(first.kept).toEqual(onDisk())
})
test('changes made at once in two windows are all kept, and shown before they are', async () => {
  const [first, second] = [await opened(), await opened()]
  const keeping = [
    first.keep((kept) => ({ ...kept, groups: [...kept.groups, 'Home'] })),
    second.keep((kept) => ({ ...kept, order: ['nas', 'pi'] })),
    first.keep((kept) => ({ ...kept, groups: [...kept.groups, 'Work'] })),
  ]
  expect(first.kept.groups).toEqual(['Home', 'Work'])
  await Promise.all(keeping)
  expect(onDisk()).toEqual({ ...NOTHING, order: ['nas', 'pi'], groups: ['Home', 'Work'] })
})
test('a list asked for before a change is kept does not take the change back', async () => {
  const remote = await opened()
  let answer: (() => void) | undefined
  crate.gate = new Promise((done) => (answer = done))
  const listing = remote.refresh()
  const keeping = remote.keep((kept) => ({ ...kept, order: ['pi', 'nas'] }))
  answer?.()
  await Promise.all([listing, keeping])
  expect(remote.kept.order).toEqual(['pi', 'nas'])
})
test('a change that could not be saved is taken back by the list on disk, and said', async () => {
  const remote = await opened()
  crate.full = true
  const keeping = remote.keep((kept) => ({ ...kept, order: ['build'] }))
  expect(remote.kept.order).toEqual(['build'])
  await keeping
  expect(remote.kept).toEqual(NOTHING)
  const { busy } = await import('../../../ui-kit/src/api')
  expect(busy.trouble).toBe('Could not save your hosts')
})

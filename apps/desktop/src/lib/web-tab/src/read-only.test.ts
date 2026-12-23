import { SpaceRoles } from '../../../../test/roles'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { disk as drive, machine } from '../../../../test/machine'
const readOnly = new SpaceRoles()

const { files } = drive
vi.mock('../../platform/src/tauri', (original) => machine(original))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('../../workspace/src/api')
await import('../../workspace-ports')
const { pages } = await import('./pages.svelte')
const WRITES = /write|rename|delete|trash|copy|create|move|snapshot|bring|remove/
const writes = () => drive.sent.filter((one) => WRITES.test(one.split(' ')[0] ?? ''))
const SHORTCUT =
  '[InternetShortcut]\r\nURL=https://svelte.dev/docs\r\n' +
  'Title=Svelte docs\r\nOrden-Added=2026-09-12T08:30:00.000Z\r\n'
const OLD = '---\nurl: https://kit.svelte.dev/\n---\n\n# Kit\n\n<https://kit.svelte.dev/>\n'
beforeEach(async () => {
  vi.restoreAllMocks()
  files.clear()
  files.set('/theirs/Svelte docs.url', SHORTCUT)
  files.set('/theirs/Kit.md', OLD)
  files.set('/mine/Kit.md', OLD)
  readOnly.clear()
  workspace.changeSpaces(() => [
    { id: 'theirs', name: 'Theirs', root: '/theirs' },
    { id: 'mine', name: 'Mine', root: '/mine' },
  ])
  workspace.activeSpaceId = 'theirs'
  workspace.tabs = []
  await workspace.loadTree()
  drive.sent.length = 0
})
const before = () => [...files.entries()].sort()
describe('in a space that may be written in', () => {
  test('an address typed into the bar is where the file points', async () => {
    await workspace.openWeb('/theirs/Svelte docs.url')
    const tab = workspace.tabs.find((one) => one.path === '/theirs/Svelte docs.url')
    if (!tab) throw new Error('no tab')
    await workspace.webAimed(tab, 'https://svelte.dev/tutorial')
    expect(files.get('/theirs/Svelte docs.url')).toContain('URL=https://svelte.dev/tutorial')
  })
  test('a website in the old format becomes a shortcut', async () => {
    workspace.activeSpaceId = 'mine'
    await workspace.loadTree()
    await workspace.openWeb('/mine/Kit.md')
    expect(files.has('/mine/Kit.url')).toBe(true)
    expect(files.has('/mine/Kit.md')).toBe(false)
  })
})
describe('in a space shared to be read', () => {
  beforeEach(() => {
    readOnly.add('/theirs')
  })
  test('an address typed into the bar goes there and writes nothing', async () => {
    await workspace.openWeb('/theirs/Svelte docs.url')
    const tab = workspace.tabs.find((one) => one.path === '/theirs/Svelte docs.url')
    if (!tab) throw new Error('no tab')
    const was = before()
    await workspace.webAimed(tab, 'https://svelte.dev/tutorial')
    expect(before()).toEqual(was)
    expect(writes()).toEqual([])
    expect(tab.doc).toBe(SHORTCUT.replace(/\r\n/g, '\n'))
  })
  test('a website in the old format opens where it points, and stays as it is', async () => {
    const was = before()
    await workspace.openWeb('/theirs/Kit.md')
    expect(before()).toEqual(was)
    expect(writes()).toEqual([])
    const tab = workspace.tabs.find((one) => one.kind === 'web')
    expect(tab?.path).toBeNull()
    expect(tab && pages.of(tab.id).url).toBe('https://kit.svelte.dev/')
  })
  test('converting the space writes nothing', async () => {
    const { links } = await import('../../link-index/src/api')
    vi.spyOn(links, 'urlOf').mockImplementation((path) => (path.endsWith('Kit.md') ? 'https://kit.svelte.dev/' : null))
    const was = before()
    expect(await workspace.convertWebsites()).toBe(0)
    expect(before()).toEqual(was)
    expect(writes()).toEqual([])
  })
})

import { mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'

const world = vi.hoisted(() => ({ read: [] as string[] }))
vi.mock('../../accounts/src/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../accounts/src/client')>()
  return {
    ...original,
    api: {
      readNote: (_token: string, id: string) => {
        world.read.push(id)
        return Promise.resolve({ content: `# ${id}\n` })
      },
    },
  }
})
const { account } = await import('../../accounts/src/api')
const { sharedWithYou } = await import('../../sharing/src/api')
const { workspace } = await import('../../workspace/src/api')
const { default: SharedFolder } = await import('./SharedFolder.svelte')
const { default: Tree } = await import('../../sidebar/src/Tree.svelte')
const { treeView } = await import('./tree-view.svelte')
treeView.shown = Tree
HTMLElement.prototype.scrollIntoView = () => undefined

const folder = {
  id: 'analysis',
  path: 'Analysis II/Analysis II.md',
  name: 'Analysis II',
  role: 'read',
  updatedAt: 1,
  owner: { name: 'Emil', email: 'emil@example.com' },
  space: { id: 'space-1', name: 'Uni' },
} as const
const note = (id: string, path: string, kind = 'note') => ({ id, path, title: id, kind, updatedAt: 1 })
let target: HTMLElement
let close: (() => void) | undefined
beforeEach(async () => {
  world.read = []
  account.token = 'guest-session'
  account.heardGuest({ id: 'g1', name: 'Windows wren' })
  sharedWithYou.items = [{ ...folder }]
  sharedWithYou.trees = {
    analysis: {
      root: { id: 'analysis', path: 'Analysis II.md' },
      notes: [
        note('analysis', 'Analysis II.md'),
        note('g2', 'Grundlagen2/Grundlagen2.md'),
        note('g2-satz', 'Grundlagen2/Satz.md'),
        note('g1', 'Grundlagen1/Grundlagen1.md'),
        note('picture', 'assets/abb-niveaulinien.png', 'file'),
      ],
      arranged: { '': ['Grundlagen2', 'Grundlagen1'] },
    },
  }
  target = document.createElement('div')
  document.body.append(target)
  close = (() => {
    const shown = mount(SharedFolder, {
      target,
      props: { tab: { note: { shared: 'analysis' }, shown: 'Analysis II' } },
    })
    return () => void unmount(shown)
  })()
  await settle()
})
afterEach(() => {
  close?.()
  target.remove()
  account.token = null
  sharedWithYou.items = []
  sharedWithYou.trees = {}
})
const rows = () => [...target.querySelectorAll<HTMLButtonElement>('[role=tree] .row')]
describe('a shared folder with no words of its own (lxorb/orden-issues#1931)', () => {
  test('shows what is in it, as the owner orders it, instead of an empty page', () => {
    expect(target.querySelector('h1')?.textContent).toBe('Analysis II')
    expect(rows().map((one) => one.textContent.trim())).toEqual(['Grundlagen2', 'Satz', 'Grundlagen1'])
    expect(rows().map((one) => one.style.getPropertyValue('--level'))).toEqual(['0', '1', '0'])
  })
  test('opens a note in it when it is chosen', async () => {
    rows()[1]?.click()
    await vi.waitFor(() => expect(workspace.active?.note.shared).toBe('g2-satz'))
    expect(world.read).toEqual(['g2-satz'])
  })
})

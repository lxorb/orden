import { mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { settle } from '../../../../test/effects/settle'

const Tree = (await import('./Tree.svelte')).default
const { rowIds } = await import('../../tree/src/api')
const { workspace } = await import('../../workspace/src/api')
HTMLElement.prototype.scrollIntoView = () => undefined

const ROOT = '/space'
const at = (name: string) => `${ROOT}/${name}.md`
const file = (path: string, is_dir = false) => {
  const name = path.split('/').pop() ?? path
  return { name, path, is_dir, modified: 0, created: 0, children: [] }
}
const holding = (...names: string[]) => ({ ...file(ROOT, true), children: names.map((name) => file(at(name))) })
const row = (name: string) => document.querySelector<HTMLElement>(`.row[data-path="${at(name)}"]`)
let drawn: ReturnType<typeof mount>
beforeEach(async () => {
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: ROOT }])
  workspace.activeSpaceId = 's'
  workspace.tree = holding('Alder', 'Birch', 'Cedar')
  workspace.clearSelection()
  drawn = mount(Tree, {
    target: document.body,
    props: {
      get tree() {
        return workspace.tree ?? holding()
      },
    },
  })
  await settle()
  row('Birch')?.focus()
  await settle()
})
afterEach(() => unmount(drawn))
async function relisted(gone: string[], ...names: string[]) {
  for (const name of gone) rowIds.gone(at(name))
  workspace.tree = holding(...names)
  await settle()
}
test('rows deleted and put back before the list is drawn again leave what was picked since, and the keyboard stays on its row', async () => {
  for (const name of ['Alder', 'Birch']) rowIds.gone(at(name))
  workspace.picked.select(at('Alder'))
  workspace.picked.toggle(at('Birch'))
  await relisted([], 'Aspen', 'Alder', 'Birch', 'Cedar')
  expect(workspace.picked.paths).toEqual([at('Alder'), at('Birch')])
  expect(document.activeElement).toBe(row('Birch'))
})
test('the row under the keyboard deleted leaves the rows picked elsewhere picked', async () => {
  workspace.picked.select(at('Alder'))
  await relisted(['Birch'], 'Alder', 'Cedar')
  expect(workspace.picked.paths).toEqual([at('Alder')])
  expect(document.activeElement).toBe(row('Cedar'))
})
test('the picked row deleted hands the pick and the keyboard to the row after it', async () => {
  workspace.picked.select(at('Birch'))
  await relisted(['Birch'], 'Alder', 'Cedar')
  expect(workspace.picked.paths).toEqual([at('Cedar')])
  expect(document.activeElement).toBe(row('Cedar'))
})
test('the row a drag holds stays in the page however far the list rolls, so the end of the drag is always heard', async () => {
  await unmount(drawn)
  const box = document.createElement('div')
  box.style.overflowY = 'auto'
  Object.defineProperty(box, 'clientHeight', { value: 280 })
  document.body.append(box)
  workspace.tree = holding(...Array.from({ length: 400 }, (_, index) => `Note ${index}`))
  drawn = mount(Tree, { target: box, props: { tree: workspace.tree } })
  await settle()
  const list = box.querySelector('ul')
  if (!list) throw new Error('the list is not drawn')
  const rolledTo = async (top: number) => {
    list.getBoundingClientRect = () => new DOMRect(0, -top, 200, 11200)
    box.dispatchEvent(new Event('scroll'))
    await settle()
  }
  row('Note 0')?.dispatchEvent(new Event('dragstart', { bubbles: true }))
  await rolledTo(8000)
  expect(row('Note 1')).toBeNull()
  row('Note 0')?.dispatchEvent(new Event('dragend', { bubbles: true }))
  await settle()
  expect(row('Note 0')).toBeNull()
  expect(workspace.panes.dragging).toBeNull()
})
test('the list of the space before takes no key once the space is changed', async () => {
  const list = document.querySelector('ul')
  expect(list?.inert).toBe(false)
  workspace.changeSpaces((all) => [...all, { id: 'away', name: 'Away', root: '/away' }])
  workspace.activeSpaceId = 'away'
  await settle()
  expect(row('Birch')).not.toBeNull()
  expect(list?.inert).toBe(true)
  workspace.tree = { ...holding(), path: '/away' }
  await settle()
  expect(list?.inert).toBe(false)
})

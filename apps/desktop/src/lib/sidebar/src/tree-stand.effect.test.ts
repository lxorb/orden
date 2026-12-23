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
  workspace.select(at('Alder'))
  workspace.toggleSelect(at('Birch'))
  await relisted([], 'Aspen', 'Alder', 'Birch', 'Cedar')
  expect(workspace.selection).toEqual([at('Alder'), at('Birch')])
  expect(document.activeElement).toBe(row('Birch'))
})
test('the row under the keyboard deleted leaves the rows picked elsewhere picked', async () => {
  workspace.select(at('Alder'))
  await relisted(['Birch'], 'Alder', 'Cedar')
  expect(workspace.selection).toEqual([at('Alder')])
  expect(document.activeElement).toBe(row('Cedar'))
})
test('the picked row deleted hands the pick and the keyboard to the row after it', async () => {
  workspace.select(at('Birch'))
  await relisted(['Birch'], 'Alder', 'Cedar')
  expect(workspace.selection).toEqual([at('Cedar')])
  expect(document.activeElement).toBe(row('Cedar'))
})

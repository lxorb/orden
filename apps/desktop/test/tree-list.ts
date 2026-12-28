import { flushSync, mount, unmount } from 'svelte'
import { afterEach } from 'vitest'
import { pane } from '../src/lib/panes/src/api'
import Tree from '../src/lib/sidebar/src/Tree.svelte'
import { workspace } from '../src/lib/workspace/src/api'
import { disk } from './machine'

export const ALPHA = '/space/Alpha.md'
export const BETA = '/space/Beta.md'
export const GAMMA = '/space/Gamma.md'
let list: ReturnType<typeof mount> | null = null
export const rowOf = (path: string) => document.querySelector<HTMLElement>(`[data-path="${path}"]`)
export const focused = () => (document.activeElement as HTMLElement | null)?.dataset.path ?? null
export async function listed(...paths: string[]) {
  HTMLElement.prototype.scrollIntoView = () => undefined
  disk.reset()
  for (const path of paths) disk.files.set(path, '# Note\n')
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/space' }])
  for (const tab of [...workspace.tabs]) workspace.close(tab.id, false)
  const first = pane('first')
  workspace.panes.restore(first, first.id)
  workspace.activeSpaceId = 's'
  workspace.clearSelection()
  await workspace.loadTree()
  list = mount(Tree, {
    target: document.body,
    props: {
      get tree() {
        return workspace.tree!
      },
    },
  })
  flushSync()
}
afterEach(() => {
  if (list) void unmount(list)
  list = null
})

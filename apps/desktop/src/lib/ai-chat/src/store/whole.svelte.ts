import { door } from '@orden/markdown/door'
import type { Thread, Whole } from '../../../ai-providers/src/api'
import { protection } from '../../../protect/src/api'
import { prompt } from '../../../ui-kit/src/api'
import { workspace } from '../../../workspace/src/api'

const sharing = door(() => import('../../../sharing/src/api'))
const refused: string[] = []
export async function wholeOf({ space }: Pick<Thread, 'space'>): Promise<Whole | null> {
  const { spaces, activeSpace } = workspace
  const root = (space ? spaces.find((one) => one.id === space) : activeSpace)?.root
  if (!root || protection.protectedIn(root).length) return null
  const { reachedByOthersIn } = await sharing()
  return { folder: root, shared: reachedByOthersIn(root), kept: protection.protectedPaths }
}
export async function trusts(folder: string): Promise<boolean> {
  if (refused.includes(folder)) return false
  const sure = await prompt.confirm('chat', {
    title: 'Trust this folder?',
    detail: 'Its CLAUDE.md, skills, hooks and MCP servers can run programs on this computer.',
    confirmLabel: 'Trust',
  })
  if (!sure) refused.push(folder)
  return sure
}
export function onWhole(told: () => void): void {
  void sharing().then(({ reachedByOthersIn }) => {
    const roots = () => workspace.spaces.map((one) => one.root)
    const facts = $derived(JSON.stringify([roots().filter(reachedByOthersIn), protection.protectedPaths]))
    $effect.root(() => {
      $effect(() => {
        if (facts) told()
      })
    })
  })
}

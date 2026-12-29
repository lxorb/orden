import { door } from '@orden/markdown/door'
import type { Thread, Whole } from '../../../ai-providers/src/api'
import { nameOf } from '../../../platform/src/api'
import { protection } from '../../../protect/src/api'
import { prompt } from '../../../ui-kit/src/api'
import { workspace } from '../../../workspace/src/api'

const sharing = door(() => import('../../../sharing/src/api'))
const refused: string[] = []
function rootOf(space?: string): string | undefined {
  const { spaces, activeSpace } = workspace
  return (space ? spaces.find((one) => one.id === space) : activeSpace)?.root
}
export async function wholeOf({ space, without, only }: Thread): Promise<Whole | null> {
  return without?.length || only ? null : wholeIn(rootOf(space))
}
export async function setupStanding(space?: string): Promise<string | null> {
  const root = rootOf(space)
  if (!root) return null
  if (protection.protectedIn(root).length) return 'Off: something in this space is protected'
  return (await sharing()).reachedByOthersIn(root) ? 'Yours only: others can write in this space' : null
}
export async function wholeIn(root: string | null | undefined): Promise<Whole | null> {
  if (!root || protection.protectedIn(root).length) return null
  const { reachedByOthersIn } = await sharing()
  return { folder: root, shared: reachedByOthersIn(root), kept: protection.protectedPaths }
}
export async function trusts(folder: string): Promise<boolean> {
  if (refused.includes(folder)) return false
  const sure = await prompt.confirm('chat', {
    title: `Trust “${nameOf(folder)}”?`,
    tip: folder,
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

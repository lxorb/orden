import { door } from '@orden/markdown/door'
import type { Thread, Whole } from '../../../ai-providers/src/api'
import { invoke, joinPath, log, nameOf } from '../../../platform/src/api'
import { protection } from '../../../protect/src/api'
import { prompt } from '../../../ui-kit/src/api'
import { workspace } from '../../../workspace/src/api'

const sharing = door(() => import('../../../sharing/src/api'))
const backend = door(() => import('../../../web-backend/src/api'))
const NAMED = ['CLAUDE.md', 'CLAUDE.local.md']
const refused: string[] = []
function rootOf(space?: string): string | undefined {
  const { spaces, activeSpace } = workspace
  return (space ? spaces.find((one) => one.id === space) : activeSpace)?.root
}
export async function wholeOf({ space, without, only }: Thread): Promise<Whole | null> {
  if (without?.length || only) return null
  return wholeIn(rootOf(space)).catch((error: unknown) => {
    log('warn', `ai: the setup of Claude Code is left out: ${String(error)}`)
    return null
  })
}
export async function setupStanding(space?: string): Promise<string | null> {
  const root = rootOf(space)
  if (!root) return null
  if (protection.protectedIn(root).length) return 'Off: something in this space is protected'
  return (await sharing()).reachedByOthersIn(root) ? 'Yours only: others can write in this space' : null
}
export async function wholeIn(root: string | null | undefined): Promise<Whole | null> {
  if (!root) return null
  const { workFolders } = await backend()
  const every = [root, ...workspace.spaces.map((one) => one.root), ...protection.protectedRoots]
  const roots = every.filter((one, at) => every.indexOf(one) === at)
  const [{ reachedByOthersIn }, folders, named] = await Promise.all([
    sharing(),
    Promise.all(roots.map(workFolders)),
    Promise.all(NAMED.map((name) => invoke('path_taken', { path: joinPath(root, name) }))),
  ])
  const shut = roots.map((one) => !!protection.protectedIn(one).length)
  const [folder] = folders[0] ?? []
  if (!folder || shut[0] || protection.protectedRoots.some((one) => !roots.includes(one))) return null
  return {
    root,
    folder,
    named: named.some(Boolean),
    shared: reachedByOthersIn(root),
    open: folders.flatMap(([now], at) => (now && !shut[at] ? [now] : [])),
    kept: folders.flatMap((all, at) => (shut[at] ? all : [])),
  }
}
export async function trusts({ root, folder }: Whole): Promise<boolean> {
  if (refused.includes(folder)) return false
  const sure = await prompt.confirm('chat', {
    title: `Trust “${nameOf(root)}”?`,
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
    const facts = $derived(JSON.stringify([roots().filter(reachedByOthersIn), protection.protectedRoots]))
    $effect.root(() => {
      $effect(() => {
        if (facts) told()
      })
    })
  })
}

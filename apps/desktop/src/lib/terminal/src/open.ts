import { onceLoaded, pressLoaded } from '@orden/contracts'
import { identifier } from '../../platform/src/api'
import type { MenuEntry } from '../../ui-kit/src/api'
import type { Tab } from '../../documents/src/api'
import { workspace } from '../../workspace/src/api'
import { TERMINAL_MARKS } from './marks'
import { shellMark } from './naming'
import { type Shell, shellName, shells } from './shells.svelte'
import { hostIdOf, startingFolder, writeSpec } from './spec'

export const remoteOpening = onceLoaded(() => import('./remote/open'))
interface Where {
  folder?: string | null
  beside?: string
  activate?: boolean
}
export async function openTerminal(shellId?: string, where: Where = {}): Promise<Tab | null> {
  const host = shellId === undefined ? null : hostIdOf(shellId)
  if (host !== null) {
    const { openRemote } = await pressLoaded(remoteOpening)
    const id = await openRemote(host, {
      ...(where.beside === undefined ? {} : { beside: where.beside }),
      behind: where.activate === false,
    })
    return workspace.tabs.find((one) => one.id === id) ?? null
  }
  const list = await shells.ask()
  const shell = list.find((one) => one.id === shellId) ?? shells.chosen
  if (!shell) return null
  const folder = where.folder === undefined ? hereFolder() : where.folder
  const text = writeSpec({ shell: shell.id, folder, key: identifier(), name: null })
  return workspace.openUnsaved('terminal', text, shellName(shell), where.beside ?? null, where.activate ?? true)
}
export function hereFolder(): string | null {
  const roots = workspace.spaces.map((space) => space.root)
  return startingFolder(workspace.active?.path ?? null, workspace.activeSpace?.root ?? null, roots)
}
export async function shellRows(make: (shell: Shell) => void): Promise<MenuEntry[]> {
  const list = await shells.ask()
  const chosen = shells.chosen?.id
  return list.map((shell) => ({
    label: shellName(shell),
    icon: TERMINAL_MARKS[shellMark(shell.id)],
    ...(shell.id === chosen ? { checked: true } : {}),
    run: () => make(shell),
  }))
}

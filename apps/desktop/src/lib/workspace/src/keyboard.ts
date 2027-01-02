import { workspace } from './workspace.svelte'

export function pageInFront(tab = workspace.active): string | null {
  return tab && workspace.isPage(tab) ? tab.id : null
}

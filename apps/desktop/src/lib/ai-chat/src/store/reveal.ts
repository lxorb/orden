import { revealPanel, workspace } from '../../../workspace/src/api'
import { chat } from './chat.svelte'

export function revealChat(): void {
  const id = chat.head?.id
  const tab = workspace.tabs.find((one) => one.kind === 'chat' && one.address === id && workspace.panes.at(one.paneId))
  if (tab) workspace.activate(tab.id)
  else if (workspace.openOn(workspace.sideOf('ask')) !== 'ask') revealPanel('ask')
}
const openHead = () => (chat.head?.kept ? chat.head : undefined)
export function chatToTab(head: { id: string; title: string } | undefined = openHead()): void {
  workspace.openChat(head?.id, head && (head.title || 'Untitled'))
  const side = workspace.sideOf('ask')
  if (workspace.openOn(side) === 'ask') workspace.closePanel(side)
}

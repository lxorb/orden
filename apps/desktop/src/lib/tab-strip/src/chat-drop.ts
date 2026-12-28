import { carriedNothing, carry, carryTab } from '../../ui-kit/src/api'
import { type Dropped, workspace } from '../../workspace/src/api'

export function droppedOnChat(tabId: string, { chat }: Dropped): boolean {
  const into = [...document.querySelectorAll<HTMLElement>('[data-chat-drop]')].find(
    (one) => one.dataset.chatDrop === chat,
  )
  const tab = workspace.tabs.find((one) => one.id === tabId)
  if (!into || !tab || chat === tabId) return false
  const transfer = new DataTransfer()
  if (tab.kind === 'web') carryTab(transfer, tabId)
  else if (tab.path) carry(transfer, [tab.path])
  else return false
  into.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
  carriedNothing()
  return true
}

import { carriedNothing, carry, carryTab } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'

export function droppedOnChat(tabId: string, { x, y }: { x: number; y: number }): boolean {
  const under = document.elementFromPoint(x, y)
  const chat = under?.closest<HTMLElement>('[data-chat-drop]')
  const tab = workspace.tabs.find((one) => one.id === tabId)
  if (!under || !chat || !tab || chat.dataset.chatDrop === tabId) return false
  const transfer = new DataTransfer()
  if (tab.kind === 'web') carryTab(transfer, tabId)
  else if (tab.path) carry(transfer, [tab.path])
  else return false
  under.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
  carriedNothing()
  return true
}

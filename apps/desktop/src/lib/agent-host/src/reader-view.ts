import type { Tab } from '../../documents/src/api'
import { workspace } from '../../workspace/src/api'
import { type Call, openedBy } from '../../agent-verbs/src/api'
import { Refused } from '../../reader-verbs/src/api'

export function readersView(call: Call, what: string): void {
  if (call.caller.agent !== null) {
    throw new Refused('by_hand', `${what} changes what the reader sees, so it is the reader's to do`)
  }
}
export function openPage(call: Call, url: string): Tab | null {
  const id = workspace.openPage(url, 'behind')
  return openedBy(
    call,
    workspace.tabs.find((one) => one.id === id),
  )
}
export async function openFile(call: Call, path: string): Promise<Tab | null> {
  await workspace.openEntry(path, { activate: false, beside: true })
  return openedBy(
    call,
    workspace.tabs.find((one) => one.path === path),
  )
}
export function openUnsaved(call: Call, kind: 'note' | 'canvas' | 'pages', words: string): Tab {
  const made = workspace.openUnsaved(kind, words, undefined, workspace.activeTabId, false)
  openedBy(call, made)
  return made
}

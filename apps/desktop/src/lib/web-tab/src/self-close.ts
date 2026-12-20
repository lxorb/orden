import { unawaited } from '@orden/contracts'
import { takeKeyboard } from '../../platform/src/api'

export async function closeItself(tab: string, opener: string): Promise<void> {
  const { workspace } = await import('../../workspace/src/api')
  const shown = workspace.activeTabId === tab
  if (workspace.tabs.some((one) => one.id === opener)) workspace.activate(opener)
  workspace.close(tab)
  if (shown) unawaited(takeKeyboard())
}

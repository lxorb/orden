import { webPages } from '@orden/contracts'
import type { Tab } from '../../documents/src/api'
import { workspace } from '../../workspace/src/api'

export const waits = (tab: Tab): boolean =>
  tab.kind === 'web' && workspace.showing(tab.paneId)?.id !== tab.id && webPages().asksIn(tab.id)
export const spoken = (tab: Tab): string => (waits(tab) ? `${tab.shown}, waiting for an answer` : tab.shown)

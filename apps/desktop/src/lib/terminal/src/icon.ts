import { workspace } from '../../workspace/src/api'
import { readSpec, writeSpec } from './spec'

export function setTerminalIcon(id: string, icon: string | null, colour: string | null): void {
  const tab = workspace.tabs.find((one) => one.id === id)
  const spec = tab?.kind === 'terminal' ? readSpec(tab.doc) : null
  if (!tab || !spec) return
  tab.note.replace(writeSpec({ ...spec, icon: icon ?? '', iconColor: colour ?? '' }), false)
  workspace.scheduleSession()
}

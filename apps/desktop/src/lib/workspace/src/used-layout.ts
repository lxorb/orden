import { webPages } from '@orden/contracts'
import { samePath } from '../../platform/src/api'
import { panels, panesOf } from '../../session/src/api'
import { workspace, worthReopening } from './workspace.svelte'

export async function useLayout(name: string) {
  const ws = workspace
  const layout = ws.layouts.of(name)
  if (!layout) return
  const kept = panesOf(layout.frame).flatMap((pane) => pane.tabs.map((tab) => tab.path))
  const here = () => ws.sets.tabsOf(ws.sets.on)
  const going = here().filter(
    (tab) => !tab.dirty && (tab.path === null || !kept.some((path) => samePath(path, tab.path))),
  )
  const ended = await ws.mayClose(going, () => void useLayout(name))
  if (!ended) return
  await ws.opened.arranging(async () => {
    const desk = await ws.built(layout)
    const batch = Date.now()
    for (const tab of here()) {
      if (tab.dirty || desk.made.some((one) => one.note === tab.note)) continue
      if (worthReopening(tab)) ws.closed.record({ ...ws.leaving(tab), batch })
      webPages().forget(tab.id)
    }
    ws.showLeft(panels.leftPanelFrom(layout.panel, ws.rightHere))
    ws.arrange(
      desk,
      here().filter((tab) => tab.dirty),
      null,
    )
    ended()
  })
}

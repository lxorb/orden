import { webPages } from '@orden/contracts'
import { samePath } from '../../platform/src/api'
import { panels, panesOf, withNewPanes } from '../../session/src/api'
import { standing } from './spaces.svelte'
import { workspace, worthReopening } from './workspace.svelte'

export async function useLayout(name: string) {
  const ws = workspace
  const saved = ws.layouts.of(name)
  if (!saved) return
  const layout = withNewPanes(saved)
  const kept = panesOf(layout.frame).flatMap((pane) => pane.tabs.map((tab) => tab.path))
  const here = () => ws.sets.tabsOf(ws.sets.on)
  const going = here().filter(
    (tab) => !tab.dirty && (tab.path === null || !kept.some((path) => samePath(path, tab.path))),
  )
  const ended = await ws.mayClose(going, () => void useLayout(name))
  if (!ended) return
  await ws.opened.arranging(async () => {
    const strips = await ws.built(layout)
    const was = here()
    const left = was.filter((tab) => !strips.some(({ read }) => read.some((one) => one?.note === tab.note)))
    const batch = Date.now()
    for (const tab of left) {
      if (tab.dirty) continue
      if (worthReopening(tab)) ws.closed.record({ ...ws.leaving(tab), batch })
      webPages().forget(tab.id)
    }
    ws.showLeft(panels.leftPanelFrom(layout.panel, ws.rightHere))
    ws.tabs = ws.tabs.filter((tab) => !was.includes(tab))
    ws.sets.sit(
      standing(layout),
      left.filter((tab) => tab.dirty),
      null,
    )
    ws.arrange(strips)
    ended()
  })
}

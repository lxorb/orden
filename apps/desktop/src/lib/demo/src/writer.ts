import { setPeers } from '@orden/editor'
import { oneEdit } from '@orden/markdown/edits'
import type { Tab } from '../../workspace/src/api'
import { scheme } from './kit'
import { TEAM } from './scenes'

export interface Written {
  text: string
  carets: { who: number; head: number }[]
}
export function writer(tab: () => Tab | null): (written: Written) => void {
  let said = ''
  return ({ text, carets }) => {
    const live = tab()?.note.live
    const key = JSON.stringify([text, carets])
    if (!live || key === said) return
    said = key
    const change = oneEdit(live.text.toString(), text)
    if (change) live.arrived([change])
    live.announce([
      setPeers.of(
        carets.map(({ who, head }) => ({
          id: who + 1,
          name: TEAM[who]?.name ?? '',
          colour: TEAM[who]?.[scheme()] ?? '',
          head,
          anchor: head,
        })),
      ),
    ])
  }
}

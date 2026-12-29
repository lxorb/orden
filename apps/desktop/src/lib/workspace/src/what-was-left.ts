import { log, samePath, readText } from '../../platform/src/api'
import { type Draft, loadSessionsLeft, loadSlots, loadWritten } from '../../session/src/api'
import { TAB_KINDS } from '../../tab-kinds/src/api'
import { sets } from './sets.svelte'
import { firstOnes, workspace } from './workspace.svelte'

export async function lookForLeft(slot: number) {
  const { looksForLeft } = await loadSlots()
  await looksForLeft((starting) => takeWhatWasLeft(slot, starting))(true)
}
async function takeWhatWasLeft(slot: number, starting: boolean): Promise<number> {
  const ws = workspace
  try {
    const { keysLeft } = await loadWritten()
    if (!(await keysLeft(slot)).length) return 0
    const { asDrafts, takeSessionsLeft } = await loadSessionsLeft()
    const take = async (drafts: Draft[]) => {
      const read = async (path: string) =>
        ws.documents.find((one) => samePath(one.path, path))?.text ?? (await readText(path))
      const notes = await asDrafts(drafts, (draft) => ({ ...ws.asksOf(draft), read }))
      const tabs = await ws.tabsFrom(notes, ws.panes.focusedId)
      const ones = new Set(
        ws.tabs.filter((tab) => TAB_KINDS[tab.kind].single && ws.panes.at(tab.paneId)).map((tab) => tab.kind),
      )
      const open = new Set(ws.tabs.map((tab) => tab.note))
      const fresh = tabs.filter(({ note, path }) => !open.has(note) && (path === null || !ws.outside(path)))
      const taken = firstOnes(fresh, ones).filter((tab) => tab !== null)
      ws.tabs = [...ws.tabs, ...taken]
      await sets.fileAway(taken)
      ws.persist()
      if (!(await ws.persisted)) throw new Error('no room to write them down')
    }
    return await takeSessionsLeft(slot, take, starting)
  } catch (error) {
    log('warn', `session: what another window left stays where it is - ${String(error)}`)
    return 0
  }
}

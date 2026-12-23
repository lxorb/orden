import { shownWords } from '@orden/markdown/escapes'
import { shownName, insideSpace, afterQuiet, frameWord, method, wordSaid } from '../../platform/src/api'
import { todos } from '../../tasks-model/src/api'
import { type Entry, workspace } from '../../workspace/src/api'
import { isTile } from '../../space-kept/src/api'

const MOST = 5
export interface WidgetRow {
  name: string
  path: string
}
export interface TodayRow {
  text: string
  at: string
  occurrence?: string
}
interface WidgetState {
  title: string
  empty: string
  notes: WidgetRow[]
  today: { title: string; empty: string; tasks: TodayRow[] }
}
export function todayRows(
  tasks: readonly { text: string; at: string; occurrence?: string }[],
  most = MOST,
): TodayRow[] {
  return tasks.slice(0, most).map((one) => ({
    text: shownWords(one.text),
    at: one.at,
    ...(one.occurrence === undefined ? {} : { occurrence: one.occurrence }),
  }))
}
export function widgetRows(notes: readonly Entry[], kept: readonly string[], most = MOST): WidgetRow[] {
  const rows: WidgetRow[] = []
  const add = (entry: Entry) => {
    if (rows.length >= most || rows.some((one) => one.path === entry.path)) return
    rows.push({ name: shownName(entry.name), path: entry.path })
  }
  for (const path of kept) {
    const found = notes.find((one) => one.path === path)
    if (found) add(found)
  }
  for (const one of [...notes].sort((a, b) => b.modified - a.modified)) add(one)
  return rows
}
function widgetState(today: TodayRow[]): WidgetState {
  const root = workspace.activeSpace?.root
  const kept = root ? workspace.bookmarks.list.filter(isTile).map((one) => insideSpace(root, one.path)) : []
  return {
    title: workspace.activeSpace?.name ?? 'Notes',
    empty: 'Nothing here',
    notes: widgetRows(
      workspace.notes.filter((one) => !workspace.archive.has(one.path)),
      kept,
    ),
    today: { title: 'Todos', empty: '', tasks: today },
  }
}
export function watchWidgets(): () => void {
  const push = method('widgets')
  if (!push) return () => undefined
  let last = ''
  let gone = false
  let today = $state.raw<TodayRow[]>([])
  const read = async () => {
    if (__ORDEN_APP__ !== 'orden') return
    const { listed } = await import('../../tasks-model/src/api')
    const { tasks } = await listed()
    today = todayRows(tasks)
  }
  const reread = afterQuiet(() => void read(), 600)
  void read()
  const stop = $effect.root(() => {
    $effect(() => {
      const held = __ORDEN_APP__ === 'orden' ? todos.todos.length : 0
      if (!workspace.protection.seen || held < 0) return
      reread()
    })
    $effect(() => {
      const said = JSON.stringify(widgetState(today))
      if (said === last) return
      last = said
      void frameWord().then((word) => {
        if (word) {
          push(word, said)
          return
        }
        if (last === said) last = ''
        void wordSaid().then((known) => {
          if (gone || last) return
          last = JSON.stringify(widgetState(today))
          push(known, last)
        })
      })
    })
  })
  return () => {
    gone = true
    reread.cancel()
    stop()
  }
}

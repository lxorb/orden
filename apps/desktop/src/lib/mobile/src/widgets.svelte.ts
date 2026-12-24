import { untilLoaded } from '@orden/contracts'
import { shownWords } from '@orden/markdown/escapes'
import { shownName, insideSpace, afterQuiet, telling } from '../../platform/src/api'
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
  occurrence?: string | undefined
}
export const todayRows = (tasks: readonly TodayRow[]): TodayRow[] =>
  tasks.slice(0, MOST).map(({ text, at, occurrence }) => ({ text: shownWords(text), at, occurrence }))
export function widgetRows(notes: readonly Entry[], kept: readonly string[]): WidgetRow[] {
  const found = kept.flatMap((path) => notes.find((one) => one.path === path) ?? [])
  const first = found.filter((one, at) => found.indexOf(one) === at)
  const newest = notes.filter((one) => !first.includes(one)).sort((a, b) => b.modified - a.modified)
  return [...first, ...newest].slice(0, MOST).map(({ name, path }) => ({ name: shownName(name), path }))
}
function widgetState(today: TodayRow[]) {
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
  const tell = telling('widgets')
  if (!tell) return () => undefined
  let today = $state.raw<TodayRow[]>([])
  const read = async () => {
    if (__ORDEN_APP__ !== 'orden') return
    const { listed } = await untilLoaded(() => import('../../tasks-model/src/api'))
    const { tasks } = await listed()
    today = todayRows(tasks)
  }
  const reread = afterQuiet(read, 600)
  void read()
  const stop = $effect.root(() => {
    $effect(() => {
      const held = __ORDEN_APP__ === 'orden' && todos.todos
      if (held && workspace.protection.seen) reread()
    })
    $effect(() => tell(widgetState(today)))
  })
  return () => {
    reread.cancel()
    stop()
  }
}

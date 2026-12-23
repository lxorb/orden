import { commandRowsLoaded, needPort } from '@orden/contracts'
import { eachHanded, type Handed, insideAnyOf, log, onTheActivity } from '../../platform/src/api'
import { appCommands } from '../../commands/src/api'
import { views } from '../../panes/src/api'
import { workspace } from '../../workspace/src/api'
import { eachShared, sharedBytes } from '../../share-sheet/src/api'
import { watchWidgets } from './widgets.svelte'

export const HANDED: ReadonlySet<string> = new Set(['new', 'search-space', 'record', 'quick-add'])
async function run(id: string): Promise<void> {
  if (!HANDED.has(id)) return
  await commandRowsLoaded()
  const view = views.of(workspace.panes.focusedId)
  const found = appCommands(view).find((one) => one.id === id)
  if (found && !found.disabled) found.run()
}
export function openable(said: string): string | null {
  const found = insideAnyOf(
    workspace.spaces.map((one) => one.root),
    said,
  )
  if (!found) log('error', `handed: ${said} is not a note in any space`)
  return found
}
async function take(asked: Handed): Promise<void> {
  const open = asked.open ? openable(asked.open) : null
  if (open) await workspace.open(open).catch(() => undefined)
  await run(asked.command)
  if (asked.tick) await ticked(asked.tick, asked.tickOccurrence)
}
async function ticked(at: string, occurrence: string | undefined): Promise<void> {
  if (__ORDEN_APP__ !== 'orden') return
  const { occurrenceSeen, tickTask } = await import('../../tasks-model/src/api')
  if (!(await tickTask(at, true, occurrenceSeen(occurrence))))
    log('error', `handed: the todo ${at} was not ticked: it is gone or on another date`)
}
async function shared(said: string, word: string): Promise<void> {
  const port = needPort('import.bring')
  const arrived = await port.shared(said)
  if (!arrived) return
  if (!(await writable())) throw new Error('no space may be written in, so the share is kept')
  const bytes = await sharedBytes(arrived, word)
  const { askNotes, sayNotes } = await import('./share-notes')
  const landed = await askNotes(arrived, bytes, ({ root, into, title }) =>
    port.landShared({ ...arrived, title }, bytes, root, into),
  )
  const path = landed?.path
  if (path) void sayNotes(`Saved to ${landed.where}`, () => void workspace.open(path).catch(() => undefined))
}
async function writable(): Promise<boolean> {
  const { canWriteAt } = await import('../../sharing/src/api')
  return workspace.shownSpaces.some((one) => canWriteAt(one.root))
}
export function startHanded(): () => void {
  if (!onTheActivity()) return () => undefined
  let turn: Promise<void> = Promise.resolve()
  const share = eachShared(shared)
  const ends = [
    watchWidgets(),
    eachHanded((asked, word) => {
      turn = turn.then(() => take(asked)).catch((error: unknown) => log('error', `handed: ${String(error)}`))
      void turn.then(() => share(word))
    }),
  ]
  return () => {
    for (const end of ends) end()
  }
}

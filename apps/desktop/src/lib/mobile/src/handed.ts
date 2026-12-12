import { commandRowsLoaded, type ImportBringPort, portOf } from '@orden/contracts'
import { assetFolder } from '../../modes/src/api'
import { log, insideAnyOf, joinPath, answer, frameWord, method, onTheActivity, wordSaid } from '../../platform/src/api'
import { appCommands } from '../../commands/src/api'
import { views } from '../../panes/src/api'
import { workspace } from '../../workspace/src/api'
import { letGo, sharedBytes } from '../../share-sheet/src/api'
import { watchWidgets } from './widgets.svelte'

interface Asked {
  command: string
  open: string
  tick: string
  tickOccurrence?: string
}
export const HANDED: ReadonlySet<string> = new Set(['new', 'search-space', 'record', 'quick-add'])
export function askedFrom(json: string): Asked {
  const nothing: Asked = { command: '', open: '', tick: '' }
  if (!json) return nothing
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return nothing
  }
  if (typeof parsed !== 'object' || parsed === null) return nothing
  const held = parsed as Record<string, unknown>
  const words = (value: unknown) => (typeof value === 'string' ? value : '')
  return {
    command: HANDED.has(words(held.command)) ? words(held.command) : '',
    open: words(held.open),
    tick: words(held.tick),
    ...(typeof held.tickOccurrence === 'string' ? { tickOccurrence: held.tickOccurrence } : {}),
  }
}
async function run(id: string): Promise<boolean> {
  if (!id) return false
  await commandRowsLoaded()
  const view = views.of(workspace.panes.focusedId)
  const found = appCommands(view).find((one) => one.id === id)
  if (!found || found.disabled) return false
  found.run()
  return true
}
export function openable(said: string): string | null {
  const found = insideAnyOf(
    workspace.spaces.map((one) => one.root),
    said,
  )
  if (!found) log('error', `handed: ${said} is not a note in any space`)
  return found
}
let retaking = false
let taking: Promise<void> | null = null
let again = false
function takeOnce(): void {
  if (taking) {
    again = true
    return
  }
  taking = take().finally(() => {
    taking = null
    if (!again) return
    again = false
    takeOnce()
  })
}
async function take(): Promise<void> {
  const word = await frameWord()
  if (!word) {
    if (!retaking) {
      retaking = true
      void wordSaid().then(takeOnce)
    }
    return
  }
  const asked = askedFrom(method('handed')?.(word) ?? '')
  const open = asked.open ? openable(asked.open) : null
  if (open) await workspace.open(open).catch(() => undefined)
  if (asked.command) await run(asked.command)
  if (asked.tick) await ticked(asked.tick, asked.tickOccurrence)
  await taken(word)
}
async function ticked(at: string, occurrence: string | undefined): Promise<void> {
  if (__ORDEN_APP__ !== 'orden') return
  const { occurrenceSeen, tickTask } = await import('../../tasks-model/src/api')
  const kept = await tickTask(at, true, occurrenceSeen({ occurrence })).catch((error: unknown) => {
    log('error', `handed: a task could not be ticked: ${String(error)}`)
    return null
  })
  if (kept === false) log('error', `handed: the todo ${at} was not ticked: it is gone or on another date`)
}
function importing(): ImportBringPort | null {
  const port = portOf('import.bring')
  return port.ok ? port.value : null
}
async function taken(word: string): Promise<void> {
  const said = method('shared')?.(word) ?? ''
  const port = said ? importing() : null
  const shared = port ? await port.shared(said) : null
  if (!port || !shared) return
  let answered = true
  try {
    if (!(await writable())) {
      answered = false
      log('error', 'shared: no space may be written in, so the share is kept')
      return
    }
    const bytes = await sharedBytes(shared, word)
    const { askNotes, sayNotes } = await import('./share-notes')
    const landed = await askNotes(shared, bytes, ({ root, into, title }) =>
      port.landShared({ ...shared, title }, bytes, root, assetFolder(joinPath(root, `${title}.md`), root), into),
    )
    const path = landed?.path
    if (path) await sayNotes(`Saved to ${landed.where}`, () => void workspace.open(path).catch(() => undefined))
  } catch (error) {
    log('error', `shared: ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    if (answered) letGo(word, said)
  }
}
async function writable(): Promise<boolean> {
  const { canWriteAt } = await import('../../sharing/src/api')
  return workspace.shownSpaces.some((one) => canWriteAt(one.root))
}
export function startHanded(): () => void {
  if (!onTheActivity()) return () => undefined
  const stopWidgets = watchWidgets()
  answer('__ordenHanded', takeOnce)
  takeOnce()
  return () => {
    answer('__ordenHanded', undefined)
    stopWidgets()
  }
}

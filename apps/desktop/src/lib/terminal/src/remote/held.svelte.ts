import { pressLoaded } from '@orden/contracts'
import { identifier, invoke, isNumber, isRecord, isString, quietly } from '../../../platform/src/api'
import { spaceMoving, spaceSets, workspace } from '../../../workspace/src/api'
import type { Tab } from '../../../documents/src/api'
import type { Allowed } from '../running'
import { orMayRun, orSay } from '../or-say'
import { endKept } from '../source'
import { filled, hostIdOf, readSpec, writeSpec } from '../spec'

export interface HeldRow {
  key: string
  shell: string
  name: string | null
  folder: string | null
  host: string | null
  program: string | null
  last: number
  open: boolean
  watched: boolean
  ended: boolean
}
interface TmuxRow {
  name: string
  attached: boolean
  last: number
  program: string | null
  folder: string | null
}
const IDLE_FOR = 7 * 24 * 60 * 60 * 1000
function heldOf(value: unknown): HeldRow | null {
  if (!isRecord(value) || !isString(value.key) || !isRecord(value.label)) return null
  const shell = filled(value.label.shell)
  if (shell === null) return null
  return {
    key: value.key,
    shell,
    name: filled(value.label.name),
    folder: filled(value.label.folder),
    host: hostIdOf(shell),
    program: filled(value.program),
    last: isNumber(value.last) ? value.last : 0,
    open: value.open === true,
    watched: isNumber(value.clients) && value.clients > (value.open === true ? 1 : 0),
    ended: isNumber(value.exit),
  }
}
function tmuxOf(value: unknown): TmuxRow | null {
  if (!isRecord(value) || !isString(value.name) || !value.name) return null
  return {
    name: value.name,
    attached: value.attached === true,
    last: isNumber(value.last) ? value.last : 0,
    program: filled(value.program),
    folder: filled(value.folder),
  }
}
function listOf<T>(value: unknown, of: (one: unknown) => T | null): T[] {
  return Array.isArray(value) ? value.flatMap((one) => of(one) ?? []) : []
}
export const heldRows = async (): Promise<HeldRow[]> =>
  listOf(await invoke<unknown>('terminal_sessions').catch(quietly), heldOf)
const holds = (key: string) => (tab: Tab) => tab.kind === 'terminal' && readSpec(tab.doc)?.key === key
function tabOf(key: string): Tab | undefined {
  return workspace.tabs.find(holds(key))
}
async function bringHere(tab: Tab): Promise<void> {
  const space = workspace.activeSpaceId
  if (space !== null) {
    await (await spaceMoving()).moveToSpace([tab.id], space)
    if (!workspace.tabHere((one) => one.id === tab.id)) await (await spaceSets()).sets.adopt([tab], space)
  }
  workspace.activate(tab.id)
}
class HeldSessions {
  list = $state.raw<HeldRow[]>([])
  tmux = $state.raw<TmuxRow[]>([])
  async refresh(): Promise<void> {
    const [held, tmux] = await Promise.all([heldRows(), invoke<unknown>('terminal_tmux').catch(quietly)])
    this.list = held.sort((a, b) => b.last - a.last)
    this.tmux = listOf(tmux, tmuxOf).sort((a, b) => b.last - a.last)
  }
  open(row: HeldRow, activate = true): string {
    const here = workspace.tabHere(holds(row.key))
    if (here) {
      if (activate) workspace.activate(here.id)
      return here.id
    }
    const there = tabOf(row.key)
    if (there) {
      if (activate) void bringHere(there)
      return there.id
    }
    const spec = { shell: row.shell, folder: row.folder, key: row.key, name: row.name }
    const name = row.name ?? 'Terminal'
    return workspace.openUnsaved('terminal', writeSpec(spec), name, null, activate).id
  }
  adopt(row: TmuxRow): string {
    const spec = {
      shell: `tmux:${row.name}`,
      folder: row.folder,
      key: identifier(),
      name: row.name,
    }
    return workspace.openUnsaved('terminal', writeSpec(spec), row.name).id
  }
  async rename(row: HeldRow, typed: string): Promise<void> {
    const here = tabOf(row.key)
    if (here) {
      const { renameTerminal } = await pressLoaded(() => import('../rename'))
      await renameTerminal(here, typed)
    } else {
      await orSay(
        `Could not rename ${row.name ?? 'the terminal'}`,
        invoke('pty_name', { key: row.key, name: typed.trim() }),
      )
    }
    await this.refresh()
  }
  idle(now = Date.now()): HeldRow[] {
    return this.list.filter((row) => !row.open && !row.watched && now - row.last > IDLE_FOR)
  }
  async endIdle(may: Allowed): Promise<void> {
    const idle = this.idle()
    for (const row of idle) await orMayRun(row.name, endKept(row.key, may))
    if (idle.length) await this.refresh()
  }
  async end({ key, name }: HeldRow, may: Allowed): Promise<void> {
    this.list = this.list.filter((one) => one.key !== key)
    await orMayRun(name, endKept(key, may))
    const ended = holds(key)
    for (const { id } of workspace.tabs) {
      const behind = workspace.twinOf(id)
      if (behind && ended(behind)) workspace.untuck(id)
    }
    const gone = workspace.tabs.filter(ended).map((tab) => tab.id)
    workspace.closeEach(gone, false)
    await this.refresh()
  }
}
export const held = new HeldSessions()

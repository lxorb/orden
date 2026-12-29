import { SvelteMap } from 'svelte/reactivity'
import { every, identifier, isRecord, log, nameOf, quietly, VAULT_MARK } from '../../platform/src/api'
import type { Tab } from '../../documents/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { busy, message } from '../../ui-kit/src/api'
import { type Space, workspace } from '../../workspace/src/api'
import { importFolder, importSpace, placedIn, type Telling, UNWRITABLE } from './apply'
import { arrive } from './arrive'
import { type Kept, keptText } from './kept'
import { vaultMark } from './obsidian'
import type { FormatId, ImportPlan, Trouble } from './plan'
import {
  failedRows,
  fixPrompt,
  lostRows,
  overall,
  type Phase,
  type Row,
  tabName,
  skippedRows,
  tallied,
  timeLeft,
} from './progress'
import { NOTHING, readAs, recognised } from './read'
import type { Source } from './sources'
import type { Rows } from './table'

interface Told {
  label: string
  title?: string
  where?: string | null
  slug?: string | null
  words?: { notes: string; files: string }
}
export interface Bring extends Told {
  name: string | ((format: FormatId) => string)
  read: () => Promise<{ sources: Source[] } | { plan: ImportPlan }>
  rows?: Rows | undefined
}
export interface Arriving {
  landed: string[]
  failed: Trouble[]
  lost: string[]
}
export interface Landing extends Told {
  land: (arriving: Arriving) => Promise<Space>
}
export type Brought = Bring | Landing
const SHORTCUT = /\.url$/i
export class ImportRun {
  readonly id = identifier()
  phase = $state<Phase>('reading')
  format = $state<FormatId | null>(null)
  name = $state('')
  current = $state('')
  done = $state(0)
  total = $state(0)
  rows = $state.raw<Row[]>([])
  error = $state<string | null>(null)
  noAccess = $state(false)
  now = $state(Date.now())
  private phaseAt = Date.now()
  private stopped = false
  private halted = () => this.stopped
  private tab: Tab | null = null
  private path: string | null = null
  private settled: Promise<void> = Promise.resolve()
  constructor(readonly bring: Brought) {}
  get fraction(): number {
    return overall(this.phase, this.done, this.total)
  }
  get left(): string | null {
    if (this.phase !== 'writing') return null
    return timeLeft(this.now - this.phaseAt, this.total ? this.done / this.total : 0)
  }
  get tally() {
    return tallied(this.rows)
  }
  get remaining(): number {
    return Math.max(0, this.total - this.done)
  }
  get prompt(): string {
    return fixPrompt({
      from: this.bring.label,
      where: this.bring.where ?? null,
      into: this.name,
      rows: this.rows,
    })
  }
  start(): Promise<string | null> {
    this.settled = this.started()
    return this.settled.then(() => this.error)
  }
  private async started(): Promise<void> {
    const stopTicking = every(() => {
      this.now = Date.now()
      this.named()
    }, 500)
    try {
      await ('land' in this.bring ? this.landing(this.bring) : this.run(this.bring))
    } catch (error) {
      if (this.stopped) return
      log('warn', `import: ${String(error)}`)
      this.error = message(error, UNWRITABLE)
      this.noAccess = isRecord(error) && error.noAccess === true
      this.enter('failed')
      if (this.tab) return
      busy.failed(this.error)
      runs.delete(this.id)
    } finally {
      stopTicking()
      this.now = Date.now()
    }
  }
  private async run(bring: Bring) {
    const here = mySpace()
    if (here && workspace.activeSpaceId !== here.id) await workspace.showSpace(here.id)
    this.open()
    const read = await bring.read()
    this.format = 'plan' in read ? read.plan.format : await recognised(read.sources)
    this.name = typeof bring.name === 'string' ? bring.name : bring.name(this.format)
    const plan = 'plan' in read ? read.plan : await this.planned(this.format, read.sources, bring.rows)
    if (this.stopped) return
    if (!plan.files.length) throw new Error([NOTHING, ...plan.lost].join(' '))
    this.rows = [...failedRows(plan.failed ?? []), ...skippedRows(plan.skipped ?? []), ...lostRows(plan.lost)]
    const mark = 'sources' in read ? await vaultMark(read.sources) : null
    this.enter('writing', plan.files.length)
    const told: Telling = {
      stopped: this.halted,
      onLanded: (file) => this.wrote({ kind: file.kind === 'note' ? 'notes' : 'files', path: file.path }),
      onFailed: (trouble) => this.wrote({ kind: 'failed', ...trouble }),
    }
    if (mark !== null) {
      const own = { kind: 'note' as const, path: VAULT_MARK, text: mark }
      const came = await importSpace((named) => placedIn(plan.files, '', [], named), this.name, told, [own])
      if (!came) return
      this.follow()
      this.finish(came.space.root, came.space.name)
      return
    }
    const root = here?.root ?? (await importRoot())
    if (!here) this.follow()
    const path = await importFolder(plan.files, root, this.name, told)
    if (path !== null) this.finish(path)
  }
  private follow() {
    const tab = workspace.tabs.find((one) => one.id === this.tab?.id)
    if (!tab) return
    workspace.sets.carry([tab], workspace.panes.focusedId)
    workspace.activate(tab.id)
  }
  private async landing(bring: Landing) {
    const arriving: Arriving = { landed: [], failed: [], lost: [] }
    const first = await busy.run('Importing', () => bring.land(arriving))
    if (workspace.activeSpaceId !== first.id) await workspace.showSpace(first.id)
    this.open()
    this.rows = [
      ...arriving.landed.map((path): Row => ({ kind: SHORTCUT.test(path) ? 'notes' : 'files', path })),
      ...failedRows(arriving.failed),
      ...lostRows(arriving.lost),
    ]
    this.finish(first.root, first.name)
  }
  private wrote(row: Row) {
    this.rows = [...this.rows, row]
    this.current = row.path
    this.done += 1
  }
  private finish(path: string, name = nameOf(path)) {
    this.path = path
    this.name = name
    this.enter('done')
    this.tab?.note.replace(keptText(this.kept()), false)
  }
  private open() {
    this.tab = workspace.openUnsaved('import', keptText(this.kept()), tabName('reading', 0, 0))
  }
  private async planned(format: FormatId, sources: Source[], rows: Rows | undefined): Promise<ImportPlan> {
    this.total = sources.length
    const counted = sources.map((source) => {
      let read = false
      const mark = () => {
        if (read || this.phase !== 'reading') return
        read = true
        this.done += 1
        this.current = source.path
      }
      const unless = () => (this.stopped ? Promise.reject(new Error('The import was cancelled.')) : null)
      return {
        ...source,
        text: () => unless() ?? source.text().then((text) => (mark(), text)),
        bytes: () => unless() ?? source.bytes().then((bytes) => (mark(), bytes)),
      }
    })
    return readAs(format, counted, rows)
  }
  private enter(phase: Phase, total = 0) {
    this.phase = phase
    this.done = 0
    this.total = total
    this.phaseAt = Date.now()
    this.current = ''
    this.named()
  }
  private named() {
    const tab = this.tab
    if (!tab) return
    const name = tabName(this.phase, this.fraction, this.tally.failed)
    if (tab.name !== name) tab.name = name
  }
  private kept(): Kept {
    return { id: this.id, label: this.bring.label, finished: this.phase === 'done' }
  }
  async show() {
    this.close()
    if (this.path !== null) await arrive(this.path, !('land' in this.bring))
  }
  async cancel() {
    this.stopped = true
    this.close()
    await this.settled
  }
  private close() {
    runs.delete(this.id)
    if (this.tab) workspace.close(this.tab.id, false)
  }
  async again() {
    await this.cancel()
    await startImport(this.bring)
  }
}
function mySpace(): Space | undefined {
  const open = workspace.activeSpace
  return [...(open ? [open] : []), ...workspace.spaces].find((space) => canWriteAt(space.root))
}
export async function importRoot(): Promise<string> {
  const root = mySpace()?.root ?? (await workspace.adoptSpace('Notes'))
  if (!canWriteAt(root)) throw new Error(UNWRITABLE)
  return root
}
export const runs = new SvelteMap<string, ImportRun>()
let turn: Promise<unknown> = Promise.resolve()
export function startImport(bring: Brought): Promise<string | null> {
  const going = turn.then(() => {
    const run = new ImportRun(bring)
    runs.set(run.id, run)
    return run.start()
  })
  turn = going.catch(quietly)
  return going
}

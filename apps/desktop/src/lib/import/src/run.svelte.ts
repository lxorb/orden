import { SvelteMap } from 'svelte/reactivity'
import { isHousekeeping } from '@orden/markdown/housekeeping'
import {
  identifier,
  invoke,
  isRecord,
  log,
  quietly,
  samePath,
  spaceHolding,
  VAULT_MARK,
  within,
} from '../../platform/src/api'
import { writeWhole } from '../../file-writes/src/api'
import type { Tab } from '../../documents/src/api'
import { busy, message } from '../../ui-kit/src/api'
import { type Space, workspace } from '../../workspace/src/api'
import { deleteSpace } from '../../spaces/src/api'
import { applyImport, type Imported, type Landed, UNWRITABLE } from './apply'
import { arrive } from './arrive'
import { type Kept, keptText } from './kept'
import { isHidden } from './names'
import { obsidianLinks, vaultMark } from './obsidian'
import type { FormatId, ImportPlan, Trouble } from './plan'
import {
  failedRows,
  failing,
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
import { detect, readAs } from './read'
import type { Source } from './sources'
import { spelledAs } from './spelled'
import { handedOn, isEmpty, takenBack } from './taken-back'
import { verified } from './verify'

interface Told {
  label: string
  title?: string
  where?: string | null
  slug?: string | null
  words?: { notes: string; files: string }
}
export interface Into {
  root: string
  folder: string
  kept?: string
}
export interface Bring extends Told {
  name: string | ((format: FormatId) => string)
  into?: Into
  read: () => Promise<{ sources: Source[] } | { plan: ImportPlan }>
}
export interface Arriving {
  made: Space[]
  mine: Imported[]
  landed: Landed[]
  failed: Trouble[]
  lost: string[]
}
export interface Landing extends Told {
  land: (arriving: Arriving) => Promise<Space>
}
export type Brought = Bring | Landing
const NOTHING = 'Nothing in there can be read as notes.'
const SHORTCUT = /\.url$/i
export class ImportRun {
  readonly id = identifier()
  phase = $state<Phase>('reading')
  format = $state<FormatId | null>(null)
  space = $state.raw<Space | null>(null)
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
  private readonly made: Space[] = []
  private readonly mine: Imported[] = []
  private readonly landed: Landed[] = []
  private under = ''
  private readonly from = workspace.activeSpaceId
  private settled: Promise<void> = Promise.resolve()
  constructor(readonly bring: Brought) {}
  get fraction(): number {
    return overall(this.phase, this.done, this.total)
  }
  get left(): string | null {
    if (this.phase !== 'writing' && this.phase !== 'checking') return null
    return timeLeft(this.now - this.phaseAt, this.total ? this.done / this.total : 0)
  }
  get tally() {
    return tallied(this.rows)
  }
  get remaining(): number {
    return this.phase === 'review' || this.phase === 'checking' ? 0 : Math.max(0, this.total - this.done)
  }
  get prompt(): string {
    return fixPrompt({
      from: this.bring.label,
      where: this.bring.where ?? null,
      space: this.space?.name ?? '',
      rows: this.rows,
    })
  }
  start(): Promise<string | null> {
    this.settled = this.started()
    return this.settled.then(() => (this.tab ? null : this.error))
  }
  private async started(): Promise<void> {
    const ticking = setInterval(() => {
      this.now = Date.now()
      this.named()
    }, 500)
    try {
      await ('land' in this.bring ? this.landing(this.bring) : this.run(this.bring))
    } catch (error) {
      if (this.halted()) return
      log('warn', `import: ${String(error)}`)
      this.error = message(error, UNWRITABLE)
      this.noAccess = isRecord(error) && error.noAccess === true
      this.enter('failed')
      if (!this.tab) {
        busy.failed(this.error)
        await this.undone().catch(quietly)
      }
    } finally {
      clearInterval(ticking)
      this.now = Date.now()
      if (this.halted()) await this.undone()
    }
  }
  private async run(bring: Bring) {
    const read = await bring.read()
    const format = 'plan' in read ? read.plan.format : await detect(read.sources)
    this.format = format
    if ('sources' in read && read.sources.every((one) => isHousekeeping(one.path) || isHidden(one.path))) {
      const lost = format ? (await readAs(format, read.sources)).lost : []
      throw new Error([NOTHING, ...lost].join(' '))
    }
    const named = bring.name
    if (bring.into) await this.join(bring.into)
    else await this.land(typeof named === 'string' ? named : named(format ?? 'markdown'))
    if (!format) throw new Error(NOTHING)
    if ('sources' in read && format === 'obsidian' && !bring.into) await this.marked(read.sources)
    const plan = 'plan' in read ? read.plan : await this.planned(format, read.sources)
    if (this.halted()) return
    if (!plan.files.length) throw new Error([NOTHING, ...plan.lost].join(' '))
    this.rows = [...failedRows(plan.failed ?? []), ...skippedRows(plan.skipped ?? []), ...lostRows(plan.lost)]
    await this.written(plan, bring.into?.folder ?? '')
    if (this.halted()) return
    await this.checked()
    if (this.halted()) return
    this.enter('review')
  }
  private async landing(bring: Landing) {
    const arriving: Arriving = { made: this.made, mine: this.mine, landed: this.landed, failed: [], lost: [] }
    const first = await busy.run('Importing', () => bring.land(arriving))
    if (workspace.activeSpaceId !== first.id) await workspace.showSpace(first.id)
    this.space = first
    this.under = first.root
    this.open()
    this.rows = [
      ...this.landed.map(({ path }): Row => ({ kind: SHORTCUT.test(path) ? 'notes' : 'files', path: shown(path) })),
      ...failedRows(arriving.failed),
      ...lostRows(arriving.lost),
    ]
    this.enter('review')
  }
  private async land(name: string) {
    const space = await workspace.addSpace(name)
    if (!space) throw new Error(UNWRITABLE)
    this.made.push(space)
    this.space = space
    this.under = space.root
    this.open()
  }
  private async join(into: Into) {
    const space = workspace.spaces.find((one) => samePath(one.root, into.root))
    if (!space) throw new Error(UNWRITABLE)
    if (workspace.activeSpaceId !== space.id) await workspace.showSpace(space.id)
    this.space = space
    this.under = into.kept ? `${space.root}/${into.kept}` : space.root
    this.open()
  }
  private open() {
    this.tab = workspace.openUnsaved('import', keptText(this.kept()), tabName('reading', 0, 0))
  }
  private async planned(format: FormatId, sources: Source[]): Promise<ImportPlan> {
    const links = format === 'obsidian' ? await obsidianLinks(sources) : undefined
    this.total = sources.length
    const counted = sources.map((source) => {
      let read = false
      const mark = () => {
        if (read || this.phase !== 'reading') return
        read = true
        this.done += 1
        this.current = source.path
      }
      const unless = () => (this.halted() ? Promise.reject(new Error('The import was cancelled.')) : null)
      return {
        ...source,
        text: () => unless() ?? source.text().then((text) => (mark(), text)),
        bytes: () => unless() ?? source.bytes().then((bytes) => (mark(), bytes)),
      }
    })
    return spelledAs(links, () => readAs(format, counted))
  }
  private async marked(sources: readonly Source[]) {
    const mark = await vaultMark(sources)
    if (mark !== null) await writeWhole(workspace, `${this.under}/${VAULT_MARK}`, mark).catch(quietly)
  }
  private async written(plan: ImportPlan, folder: string) {
    const space = this.space
    if (!space) return
    this.enter('writing', plan.files.length)
    await applyImport(
      plan,
      { root: space.root, folder },
      {
        stopped: this.halted,
        onStart: (mine) => void this.mine.push(mine),
        onLanded: (one) => {
          this.landed.push(one)
          this.rows = [...this.rows, { kind: one.file.kind === 'note' ? 'notes' : 'files', path: one.file.path }]
          this.current = one.file.path
          this.done += 1
        },
        onFailed: (trouble) => {
          this.rows = [...this.rows, ...failedRows([trouble])]
          this.done += 1
        },
      },
    )
  }
  private async checked() {
    this.enter('checking', this.landed.length)
    for (const { file, path, fresh } of this.landed) {
      if (this.halted()) return
      this.current = file.path
      const why = fresh ? await verified(file, path) : null
      if (why) this.rows = failing(this.rows, file.path, why)
      this.done += 1
    }
  }
  private enter(phase: Phase, total = 0) {
    this.phase = phase
    this.done = 0
    this.total = total
    this.phaseAt = Date.now()
    this.current = ''
    this.named()
    if (phase === 'review') this.tab?.note.replace(keptText(this.kept()), false)
  }
  private named() {
    const tab = this.tab
    if (!tab) return
    const name = tabName(this.phase, this.fraction, this.tally.failed)
    if (tab.name !== name) tab.name = name
  }
  kept(): Kept {
    return {
      id: this.id,
      space: this.space?.id ?? '',
      from: this.from,
      label: this.bring.label,
      finished: this.phase === 'review',
      made: this.made.some((one) => one.id === this.space?.id),
    }
  }
  async complete() {
    const tab = this.tab
    runs.delete(this.id)
    if (tab) workspace.close(tab.id, false)
    if (this.space) await arrive(this.space, !('land' in this.bring))
  }
  async cancel() {
    this.stopped = true
    await this.settled
    if (runs.has(this.id)) await inTurn(() => this.undone())
  }
  private async undone() {
    if (!runs.delete(this.id)) return
    const others = [...runs.values()]
    for (const mine of this.mine) {
      for (const run of others) run.inherit(mine)
      await takenBack(mine, this.under)
    }
    if (this.tab) workspace.close(this.tab.id, false)
    const { sync } = await import('../../sync-store/src/api')
    for (const space of this.made) {
      if (others.some((run) => run.space?.id === space.id) || !(await isEmpty(space.root))) continue
      if (sync.remoteIdFor(space.root) === null) await workspace.deleteSpace(space.id)
      else await deleteSpace(space)
    }
    await back(this.from)
  }
  private inherit(mine: Imported) {
    const paths = handedOn(mine, this.landed)
    if (paths.length) this.mine.push({ ...mine, paths })
  }
  async again() {
    await this.cancel()
    await startImport(this.bring)
  }
}
function shown(path: string): string {
  const space = spaceHolding(workspace.spaces, path)
  return space ? (within(space.root, path) ?? path) : path
}
async function back(from: string | null) {
  if (from && workspace.spaces.some((one) => one.id === from)) await workspace.showSpace(from)
}
export async function removed(id: string, from: string | null) {
  const space = workspace.spaces.find((one) => one.id === id)
  if (!space) return
  await deleteSpace(space)
  if (!workspace.spaces.some((one) => one.id === id)) await back(from)
}
export async function kept(tab: Tab) {
  workspace.close(tab.id, false)
  await workspace.loadTree()
}
export const runs = new SvelteMap<string, ImportRun>()
let turn: Promise<unknown> = Promise.resolve()
function inTurn<Result>(work: () => Promise<Result>): Promise<Result> {
  const going = turn.then(work)
  turn = going.catch(quietly)
  return going
}
export const startImport = (bring: Brought): Promise<string | null> =>
  inTurn(() => {
    const run = new ImportRun(bring)
    runs.set(run.id, run)
    return run.start()
  })
export async function openAccess() {
  await invoke('open_full_disk_access').catch(() => undefined)
}

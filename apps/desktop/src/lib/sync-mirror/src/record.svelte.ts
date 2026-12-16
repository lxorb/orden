import { ChangedSince, needPort, syncStore, workspaceView } from '@orden/contracts'
import { isWebTarget } from '@orden/markdown/links'
import {
  log,
  insideSpace,
  withinSpace,
  forget,
  isRecord,
  keepJson,
  stored,
  invokeArriving,
  readText,
} from '../../platform/src/api'
import type { FileOp } from '../../file-ops/src/api'
import type { Answer, Clash } from './conflicts'

const STORAGE_KEY = 'orden:sync-log'
interface Saved {
  clashes?: unknown
}
function isClash(value: unknown): value is Clash {
  if (!value || typeof value !== 'object') return false
  const one = value as Partial<Clash>
  return typeof one.path === 'string' && typeof one.id === 'string' && typeof one.at === 'number'
}
class Record {
  clashes = $state<Clash[]>([])
  readonly waiting = $derived(this.clashes.length)
  restore() {
    const held: unknown = stored(STORAGE_KEY)
    const saved: Saved = isRecord(held) ? held : {}
    this.clashes = Array.isArray(saved.clashes) ? saved.clashes.filter(isClash) : []
  }
  clash(clash: Clash) {
    const same = (one: Clash) => one.id === clash.id || one.path === clash.path
    this.clashes = this.clashes.some(same)
      ? this.clashes.map((one) => (same(one) ? clash : one))
      : [...this.clashes, clash]
    this.persist()
  }
  follow(op: FileOp) {
    if (op.op === 'created') return
    const from = op.op === 'moved' ? op.from : op.path
    const under = (path: string) => {
      const was = from.replace(/\\/g, '/')
      const one = path.replace(/\\/g, '/')
      return one === was ? '' : one.startsWith(`${was}/`) ? one.slice(was.length) : null
    }
    if (!this.clashes.some((one) => under(one.path) !== null)) return
    this.clashes =
      op.op === 'moved'
        ? this.clashes.map((one) => {
            const rest = under(one.path)
            return rest === null ? one : { ...one, path: op.to + rest }
          })
        : this.clashes.filter((one) => under(one.path) === null)
    this.persist()
  }
  readonly held = $derived(new Set(this.clashes.map((one) => one.path)))
  async settle(clash: Clash, answer: Answer): Promise<void> {
    try {
      await this.settling(clash, answer)
    } catch (error) {
      const { NotWritten } = await import('./write-down')
      if (!(error instanceof ChangedSince || error instanceof NotWritten)) throw error
      log('warn', `sync: ${clash.path} still waits to be settled - ${String(error)}`)
    }
  }
  private async settling(clash: Clash, answer: Answer): Promise<void> {
    const notes = syncStore()
    const recorded = notes?.pathOf(clash.id) ?? null
    const judged = placed(clash.path)
    const followed =
      recorded !== null &&
      judged !== null &&
      recorded !== judged &&
      notes?.idOf(judged) === null &&
      (await invokeArriving<string>('read_note', { path: judged }).then(
        () => true,
        () => false,
      ))
    const now = followed ? null : recorded
    const there = now === null && !followed ? (notes?.idOf(clash.path) ?? null) : null
    const elsewhere = there !== null && there !== clash.id
    const path = placed(now ?? clash.path)
    if (path === null) {
      log('warn', 'sync: a note waiting to be settled is in no space, so it was let go of')
      this.forget(clash.path)
      return
    }
    if (elsewhere) {
      log('warn', 'sync: a note waiting to be settled has gone, so its other copy is kept beside')
      if (answer !== 'mine') {
        const [{ conflictPath }, { writeOver }] = await Promise.all([
          import('@orden/markdown/paths'),
          import('./write-down'),
        ])
        await writeOver(conflictPath(path), clash.theirs)
      }
      this.forget(clash.path)
      return
    }
    if (answer === 'theirs') {
      const { writeOver } = await import('./write-down')
      await writeOver(path, clash.theirs)
      await needPort('sync.workspace').wroteHere(path)
    }
    if (answer === 'both' && isWebTarget(path)) {
      const [{ settleShortcuts }, { writeDown }] = await Promise.all([
        import('@orden/scan/settle'),
        import('./write-down'),
      ])
      const ours = await readText(path)
      if (ours !== null) {
        const one = settleShortcuts(path, ours, clash.theirs, false)
        await writeDown(path, one, { kind: 'text', text: ours })
        await needPort('sync.workspace').wroteHere(path)
      }
    } else if (answer === 'both') {
      const [{ conflictPath }, { writeOver }] = await Promise.all([
        import('@orden/markdown/paths'),
        import('./write-down'),
      ])
      await writeOver(conflictPath(path), clash.theirs)
    }
    this.forget(clash.path)
    if (followed) void notes.moved(recorded, path)
  }
  forget(path: string) {
    this.clashes = this.clashes.filter((one) => one.path !== path)
    this.persist()
  }
  forgetEverything() {
    this.clashes = []
    forget(STORAGE_KEY)
  }
  private persist() {
    keepJson(STORAGE_KEY, { clashes: this.clashes })
  }
}
export const record = new Record()
function placed(path: string): string | null {
  for (const space of workspaceView().spaces) {
    const relative = withinSpace(space.root, path)
    if (relative !== null) return insideSpace(space.root, relative)
  }
  return null
}

import { untrack } from 'svelte'
import { links, readsWords } from '../../link-index/src/api'
import {
  heldUntilTaken,
  invoke,
  keptShaped,
  log,
  quietly,
  samePath,
  fileThere,
  type Missing,
  oneWriteAt,
  within,
  withinSpace,
  whenQuiet,
  windows,
  readText,
} from '../../platform/src/api'
import { unawaited } from '@orden/contracts'
import { isBaseTarget } from '@orden/markdown/links'
import { landedElsewhere, type SpaceChange, type SpaceNews, watchSpaces } from '../../crate/src/api'
import { sync } from '../../sync-store/src/api'
import type { FileOp } from '../../file-ops/src/api'
import { landing } from '../../file-ops/src/late'
import { moveEnds } from './moves'
import { workspace } from './workspace.svelte'
import { unixLines } from '../../documents/src/api'
import { services } from './services'

const LOCK = 'orden:space-watch'
const LEFT = 'space-watch-left'
function dotted(path: string): boolean {
  const space = workspace.spaces.find((one) => withinSpace(one.root, path) !== null)
  const inside = space ? withinSpace(space.root, path) : null
  return (inside ?? path).split('/').some((part) => part.startsWith('.'))
}
const listAgain = whenQuiet(() => void workspace.loadTree(), 100)
function heldHere(path: string) {
  const note = workspace.documentAt(path)
  return note && !sync.joinedOf(note) ? note : null
}
async function lookAt(path: string): Promise<void> {
  const taken = async () => {
    const note = heldHere(path)
    if (!note) return
    const read = await readText(path)
    if (read === null) return
    const disk = unixLines(read)
    if (disk === note.onDisk) return
    if (note.dirty || note.holdingBack) {
      workspace.owedWords(note)
      return
    }
    note.readFromDisk(disk)
    links.noteSaved(path, disk, 'here')
    windows.say('words', { path, text: disk })
  }
  await workspace.holdingWrites(path, taken, taken)
}
async function reread(path: string, seen?: { size: number; mtime: number; mark?: string }): Promise<void> {
  const text = await readText(path)
  if (text === null) return
  links.noteSaved(path, text, 'here', undefined, seen)
  windows.say('words', { path, text })
}
async function told(seen: FileOp) {
  const op: FileOp = { ...seen, outside: true }
  windows.say('file-op', { op })
  await workspace.fileOps.tell({ ...op, heard: true, watched: true })
}
const kindOf = (dir: boolean) => (dir ? 'folder' : 'file')
function vanished(path: string, dir: boolean, { root }: Missing) {
  workspace.keepUnsavedUnder(path)
  const op = { op: 'removed', path, kind: kindOf(dir), root } as const
  workspace.opened.follow(op, (id) => workspace.close(id))
  workspace.closed.follow(op)
  void links.follow(op)
}
async function gone(path: string, dir: boolean, heard = false) {
  const under = workspace.opened.all.filter((one) => one.path !== null && within(path, one.path) !== null)
  const seen = await Promise.all(under.map((one) => one.lastSeenIn()))
  const missing = await workspace.missing(path)
  if (!missing || seen.some((one) => one !== null && one !== missing.now)) return
  vanished(path, dir, missing)
  if (!heard) windows.say('vanished', { path, dir })
  listAgain()
}
function lockedAlike(from: string, to: string) {
  workspace.protection.copied(from, to, workspace.rootHolding(from), workspace.rootHolding(to))
}
async function moved(from: string, to: string, dir: boolean) {
  if (!samePath(from, to) && (await fileThere(from))) {
    lockedAlike(from, to)
    return
  }
  if (dir) await invoke('trash_follows', { from, to }).catch(quietly)
  await told({
    op: 'moved',
    from,
    to,
    kind: kindOf(dir),
    root: workspace.rootHolding(from),
    into: workspace.rootHolding(to),
  })
  await moveEnds([{ from, to, kind: kindOf(dir) }])
  listAgain()
}
async function came(path: string, dir: boolean) {
  await told({ op: 'created', path, kind: kindOf(dir), root: workspace.rootHolding(path) })
  listAgain()
}
export async function heardChange(change: SpaceChange): Promise<void> {
  if (!change.dir) await oneWriteAt(change.path, (turn) => turn.write(() => undefined))
  if (dotted(change.path)) {
    if (change.kind !== 'renamed' || dotted(change.from)) return
    if (!landing(change.path)) lockedAlike(change.from, change.path)
    return gone(change.from, change.dir)
  }
  if (!change.dir) {
    const { paperRewritten, sheetArrived } = await services().sheets()
    sheetArrived(change.path)
    if (change.kind !== 'removed' && /\.pdf$/i.test(change.path)) paperRewritten(change.path)
  }
  if (change.kind === 'removed') return gone(change.path, change.dir)
  if (change.kind === 'renamed') {
    if (landing(change.path)) return
    await moved(change.from, change.path, change.dir)
  }
  if (change.kind === 'created') await came(change.path, change.dir)
  if (change.dir) return
  if (heldHere(change.path)) await lookAt(change.path)
  else if (isBaseTarget(change.path) || (readsWords(change.path) && change.kind !== 'renamed'))
    await reread(change.path, change)
}
async function lookAtAll(): Promise<void> {
  await Promise.all(workspace.documents.flatMap((one) => one.path ?? []).map(lookAt))
}
function caughtUp(root: string) {
  for (const { path } of workspace.files)
    if (isBaseTarget(path) && withinSpace(root, path) !== null) unawaited(reread(path))
  unawaited(links.catchUp(root))
  unawaited(
    services()
      .sheets()
      .then((sheets) => sheets.papersCaughtUp(root)),
  )
}
let hearing: Promise<void> = Promise.resolve()
let deaf: readonly string[] = []
export function heardNews(news: SpaceNews): Promise<void> {
  const heard = async () => {
    if (news.unwatched) {
      log('warn', `not all of ${news.root} can be watched: ${news.unwatched}`)
      if (!deaf.includes(news.root)) deaf = [...deaf, news.root]
    }
    if (news.gone) return
    const landed = landedElsewhere(news.changes)
    for (const change of news.changes) {
      const to = change.kind === 'removed' ? landed.get(change.path) : undefined
      if (to !== undefined) lockedAlike(change.path, to)
      await heardChange(change).catch((error: unknown) => {
        log('error', `outside: ${change.path} - ${String(error)}`)
      })
    }
    if (news.scan) {
      listAgain()
      await lookAtAll()
      caughtUp(news.root)
    }
  }
  hearing = hearing.then(heard).catch((error: unknown) => log('error', `outside: ${news.root} - ${String(error)}`))
  return hearing
}
type Heard = (news: SpaceNews) => void
export class TheWatch {
  private held: symbol | null = null
  private asked = false
  private armed: string | null = null
  private arming: Promise<void> = Promise.resolve()
  private engine: Heard | null = null
  constructor(private readonly line: Pick<typeof windows, 'say' | 'hear'> = windows) {
    line.hear(LEFT, () => {
      this.armed = null
      this.arm()
    })
  }
  follow(): void {
    if (!this.asked) this.hold(false)
    this.arm()
  }
  heardBy(engine: Heard): () => void {
    this.engine = engine
    if (!this.held) this.hold(true)
    return () => {
      if (this.engine === engine) this.engine = null
    }
  }
  private hold(steal: boolean) {
    this.asked = true
    const mine = Symbol(LOCK)
    const held = () => {
      this.held = mine
      this.arm()
    }
    void heldUntilTaken(LOCK, held, steal).then(async () => {
      if (this.held !== mine) {
        this.asked = false
        return
      }
      this.held = null
      this.armed = null
      await this.arming
      this.line.say(LEFT)
      this.hold(false)
    })
  }
  private arm() {
    if (!this.held) return
    const roots = workspace.spaces
      .map((one) => one.root)
      .filter((root) => !keptShaped(root))
      .sort()
    const said = JSON.stringify(roots)
    if (said === this.armed) return
    this.armed = said
    deaf = []
    const heard = (news: SpaceNews) => {
      if (this.engine) this.engine(news)
      else void heardNews(news)
    }
    this.arming = this.arming
      .then(() => watchSpaces(roots, heard))
      .catch((error: unknown) => {
        if (this.armed === said) this.armed = null
        log('warn', `outside: the spaces are not watched - ${String(error)}`)
      })
  }
}
export const theWatch = new TheWatch()
export function hearOutside(): void {
  windows.hear('vanished', ({ path, dir }) => unawaited(gone(String(path), dir === true, true)))
  $effect.root(() => {
    $effect(() => {
      void workspace.spaces.map((one) => one.root)
      untrack(() => theWatch.follow())
    })
  })
  window.addEventListener('focus', () => {
    void workspace.lookAgain()
    theWatch.follow()
    void lookAtAll()
    deaf.forEach(caughtUp)
  })
}

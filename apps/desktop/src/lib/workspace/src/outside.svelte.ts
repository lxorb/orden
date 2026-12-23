import { untrack } from 'svelte'
import { links, readsWords } from '../../link-index/src/api'
import { account } from '../../accounts/src/api'
import { keptShaped, log, samePath, fileThere, withinSpace, whenQuiet, windows, readText } from '../../platform/src/api'
import { unawaited } from '@orden/contracts'
import { isBaseTarget } from '@orden/markdown/links'
import { onUnwatched, landedElsewhere, type SpaceChange, type SpaceNews, watchSpaces } from '../../crate/src/api'
import { sync } from '../../sync-store/src/api'
import { type Leadership, leadSync } from '../../sync-client/src/api'
import { type FileOp, landing } from '../../file-ops/src/api'
import { workspace } from './workspace.svelte'
import { unixLines } from '../../documents/src/api'
import { services } from './services'

const NO_ENGINE = 'no-engine'
function dotted(path: string): boolean {
  const space = workspace.spaces.find((one) => withinSpace(one.root, path) !== null)
  const inside = space ? withinSpace(space.root, path) : null
  return (inside ?? path).split('/').some((part) => part.startsWith('.'))
}
const listAgain = whenQuiet(() => void workspace.loadTree(), 100)
function heldHere(path: string) {
  const note = workspace.documentAt(path)
  return note && !sync.engine?.joinedOf(note) ? note : null
}
async function lookAt(path: string): Promise<void> {
  const taken = async () => {
    const note = heldHere(path)
    if (!note) return
    const read = await readText(path)
    if (read === null) return
    const disk = unixLines(read)
    if (disk === note.onDisk) return
    if (note.dirty || note.live.holdingBack) {
      workspace.owedWords(note)
      return
    }
    note.readFromDisk(disk)
    links.noteSaved(path, disk)
    windows.say('words', { path, text: disk })
  }
  await workspace.holdingWrites(path, taken, taken)
}
async function reread(path: string): Promise<void> {
  const text = await readText(path)
  if (text === null) return
  links.noteSaved(path, text)
  windows.say('words', { path, text })
}
async function told(seen: FileOp) {
  const op: FileOp = { ...seen, outside: true }
  windows.say('file-op', { op })
  await workspace.fileOps.tell({ ...op, heard: true, watched: true })
}
const kindOf = (dir: boolean) => (dir ? 'folder' : 'file')
function vanished(path: string, dir: boolean) {
  workspace.keepUnsavedUnder(path)
  const op = { op: 'removed', path, kind: kindOf(dir), root: workspace.rootHolding(path) } as const
  workspace.opened.follow(op, (id) => workspace.close(id))
  workspace.closed.follow(op)
  void links.follow(op)
}
async function gone(path: string, dir: boolean) {
  if ((await fileThere(path)) || !(await fileThere(workspace.rootHolding(path) ?? path))) return
  vanished(path, dir)
  windows.say('vanished', { path, dir })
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
  await told({
    op: 'moved',
    from,
    to,
    kind: kindOf(dir),
    root: workspace.rootHolding(from),
    into: workspace.rootHolding(to),
  })
  listAgain()
}
async function came(path: string, dir: boolean) {
  await told({ op: 'created', path, kind: kindOf(dir), root: workspace.rootHolding(path) })
  listAgain()
}
export async function heardChange(change: SpaceChange): Promise<void> {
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
    await reread(change.path)
}
async function lookAtAll(): Promise<void> {
  await Promise.all(workspace.documents.flatMap((one) => one.path ?? []).map(lookAt))
}
function caughtUp(root: string) {
  for (const { path } of workspace.files)
    if (isBaseTarget(path) && withinSpace(root, path) !== null) unawaited(reread(path))
  unawaited(links.catchUp(root))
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
const engineWatches = () => account.syncable && account.user?.syncVersion === 2
export class TheWatch {
  private giving: AbortController | null = null
  private lead: Leadership | null = null
  private armed: string | null = null
  settle(): void {
    if (engineWatches()) this.letGo()
    else void this.leadAndArm()
  }
  letGoOfByEngine(): void {
    this.armed = null
    this.settle()
  }
  private arm() {
    if (!this.lead || engineWatches()) return
    const roots = workspace.spaces
      .map((one) => one.root)
      .filter((root) => !keptShaped(root))
      .sort()
    const said = JSON.stringify(roots)
    if (said === this.armed) return
    this.armed = said
    deaf = []
    void watchSpaces(roots, (news) => void heardNews(news)).catch((error: unknown) => {
      if (this.armed === said) this.armed = null
      log('warn', `outside: the spaces are not watched - ${String(error)}`)
    })
  }
  private letGo() {
    this.giving?.abort()
    this.giving = null
    this.lead?.release()
    this.lead = null
    this.armed = null
  }
  private async leadAndArm() {
    if (this.lead || this.giving) {
      this.arm()
      return
    }
    const mine = new AbortController()
    this.giving = mine
    const got = await leadSync(mine.signal, NO_ENGINE)
    if (this.giving !== mine) {
      got?.release()
      return
    }
    this.giving = null
    this.lead = got
    this.arm()
  }
}
export function hearsUnwatched(
  watch: TheWatch,
  line: {
    say(kind: string): void
    hear(kind: string, listener: () => void): () => unknown
  } = windows,
): () => void {
  const told = onUnwatched(() => {
    watch.letGoOfByEngine()
    line.say('spaces-unwatched')
  })
  const heard = line.hear('spaces-unwatched', () => watch.letGoOfByEngine())
  return () => {
    told()
    heard()
  }
}
export function hearOutside(): void {
  const watch = new TheWatch()
  hearsUnwatched(watch)
  windows.hear('vanished', ({ path, dir }) => {
    vanished(String(path), dir === true)
    listAgain()
  })
  $effect.root(() => {
    $effect(() => {
      void engineWatches()
      void workspace.spaces.map((one) => one.root)
      untrack(() => watch.settle())
    })
  })
  window.addEventListener('focus', () => {
    void workspace.lookAgain()
    if (engineWatches()) return
    void lookAtAll()
    deaf.forEach(caughtUp)
  })
}

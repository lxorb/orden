import { BOOKMARK_KINDS, type Bookmark, type BookmarkKind, type SyncStorePort, syncStore } from '@orden/contracts'
import { isNumber, isRecord, isString, listTurned, pathKey, relativeTo, samePath, within } from '../../platform/src/api'
import { carried, moving } from '../../file-ops/src/api'
import { Buried } from './item-meta.svelte'
import type { By, Calls, Said } from './pushing'
import { SharedBySpace } from './shared'

const STORAGE_KEY = 'orden:bookmarks'
const BURIED_KEY = 'orden:bookmarks-buried'
export const MOST_BOOKMARKS = 60
const POINTS_AT_A_FILE: ReadonlySet<BookmarkKind> = new Set(['note', 'folder', 'heading', 'block'])
const LONGEST_ID = 64
const LONGEST_VIEW = 400
export function isBookmark(value: unknown): value is Bookmark {
  return (
    isRecord(value) &&
    BOOKMARK_KINDS.some((kind) => kind === value.kind) &&
    isString(value.path) &&
    isString(value.text) &&
    (value.view === undefined || (isString(value.view) && value.view.length <= LONGEST_VIEW))
  )
}
function idIn(value: unknown): string | null {
  return isString(value) && value.length > 0 && value.length <= LONGEST_ID ? value : null
}
function ungrouped(list: readonly unknown[]): unknown[] {
  const groupOf = (one: unknown) => (isRecord(one) && one.kind === 'group' && isString(one.path) ? one.path : null)
  const groups = list.map(groupOf).filter((one): one is string => one !== null)
  const parentOf = (one: unknown) =>
    isRecord(one) && isString(one.parent) && groups.includes(one.parent) ? one.parent : null
  const out: unknown[] = []
  const seen: string[] = []
  const take = (group: string | null) => {
    if (group !== null && seen.includes(group)) return
    if (group !== null) seen.push(group)
    for (const one of list) {
      if (parentOf(one) !== group) continue
      const inner = groupOf(one)
      if (inner === null) out.push(one)
      else take(inner)
    }
  }
  take(null)
  for (const group of groups) take(group)
  return out
}
export function bookmarkList(value: unknown): Bookmark[] {
  if (!Array.isArray(value)) return []
  return ungrouped(value)
    .filter(isBookmark)
    .map((one) => {
      const id = POINTS_AT_A_FILE.has(one.kind) ? idIn(one.id) : null
      return {
        kind: one.kind,
        path: one.path,
        text: one.text,
        ...(one.view ? { view: one.view } : {}),
        ...(id ? { id } : {}),
      }
    })
    .slice(0, MOST_BOOKMARKS)
}
export function located(
  root: string,
  list: readonly Bookmark[],
  ids: Pick<SyncStorePort, 'entryIdAt' | 'entryPathOf'>,
  { moves = true }: { moves?: boolean } = {},
): Bookmark[] {
  const found = list.map((mark) => {
    if (!POINTS_AT_A_FILE.has(mark.kind)) return mark
    const file = fileOf(mark)
    const there = mark.id ? ids.entryPathOf(root, mark.id) : null
    if (there !== null) return there === file || !moves ? mark : refiled(mark, there)
    const here = ids.entryIdAt(root, file)
    return here === null || here === mark.id ? mark : { ...mark, id: here }
  })
  return found.filter((one, at) => found.findIndex((other) => sameBookmark(one, other)) === at)
}
export function isTile(mark: Bookmark): boolean {
  return mark.kind === 'note'
}
function fileOf(mark: Bookmark): string {
  const cut = mark.kind === 'block' ? mark.path.indexOf('#') : -1
  return cut === -1 ? mark.path : mark.path.slice(0, cut)
}
const refiled = (mark: Bookmark, file: string): Bookmark => ({
  ...mark,
  path: file + mark.path.slice(fileOf(mark).length),
})
interface Grave {
  at: number
  rest: string
  mark: Bookmark
}
function gravesOf(saved: unknown): Grave[] | null {
  if (!Array.isArray(saved)) return null
  const kept = saved.flatMap((one: unknown) => {
    const [mark] = isRecord(one) ? bookmarkList([one.mark]) : []
    return mark && isRecord(one) && isNumber(one.at) && isString(one.rest) ? [{ at: one.at, rest: one.rest, mark }] : []
  })
  return kept.length ? kept : null
}
export function sameBookmark(one: Bookmark, other: Bookmark): boolean {
  return one.kind === other.kind && samePath(one.path, other.path) && one.text === other.text
}
function sameList(one: readonly Bookmark[], other: readonly Bookmark[]): boolean {
  if (one.length !== other.length) return false
  return one.every((mark, at) => {
    const theirs = other[at]
    return !!theirs && sameBookmark(mark, theirs)
  })
}
const holds = (list: readonly Bookmark[], mark: Bookmark | null): boolean =>
  !!mark && list.some((one) => sameBookmark(one, mark))
export function mergeBookmarks(theirs: readonly Bookmark[], mine: readonly Bookmark[]): Bookmark[] {
  const extra = mine.filter((one, at) => !holds(theirs, one) && !holds(mine.slice(0, at), one))
  return [...theirs, ...extra].slice(0, Math.max(theirs.length, MOST_BOOKMARKS))
}
function turned(now: readonly Bookmark[], from: readonly Bookmark[], to: readonly Bookmark[]): Bookmark[] {
  return [
    ...to.filter((one) => holds(now, one) || !holds(from, one)),
    ...now.filter((one) => !holds(to, one) && !holds(from, one)),
  ].slice(0, MOST_BOOKMARKS)
}
const keyOf = ({ kind, path, text }: Bookmark) => JSON.stringify([kind, pathKey(path), text])
interface List {
  list: Bookmark[]
}
export class Bookmarks extends SharedBySpace<List> {
  protected override readonly readers = true
  private get ids(): SyncStorePort | null {
    return syncStore()
  }
  private readonly buried = new Buried(BURIED_KEY, gravesOf)
  constructor(
    private readonly root: () => string | null,
    changed?: () => void,
  ) {
    super(
      STORAGE_KEY,
      (one) => ({ list: bookmarkList(one.list) }),
      { list: [] },
      {
        fold: (theirs, mine, _, base) => ({
          list: listTurned(mine.list, base?.list ?? [], theirs.list, keyOf).slice(0, MOST_BOOKMARKS),
        }),
        same: (one, other) => sameList(one.list, other.list),
      },
      { changed },
    )
  }
  get list(): Bookmark[] {
    const root = this.root()
    return root === null ? [] : this.of(root)
  }
  of(root: string): Bookmark[] {
    return this.held(root).list
  }
  indexOf(mark: Bookmark | null): number | null {
    const at = mark ? this.list.findIndex((held) => sameBookmark(held, mark)) : -1
    return at < 0 ? null : at
  }
  has(mark: Bookmark | null): boolean {
    return holds(this.list, mark)
  }
  toggle(mark: Bookmark | null) {
    if (mark) this.toggleAll([mark])
  }
  toggleAll(marks: readonly Bookmark[]) {
    const root = this.root()
    if (!marks.length || root === null) return
    const away = marks.every((mark) => this.has(mark))
    this.edit(root, (list) => (away ? list.filter((one) => !holds(marks, one)) : mergeBookmarks(list, marks)))
  }
  move(from: number, to: number) {
    const root = this.root()
    if (root === null) return
    const held = this.of(root)
    const mark = held[from]
    if (!mark || to < 0 || to >= held.length || from === to) return
    const rest = held.filter((_, at) => at !== from)
    this.put(root, [...rest.slice(0, to), mark, ...rest.slice(to)])
  }
  remove(mark: Bookmark, root = this.root()) {
    if (root !== null) this.edit(root, (list) => list.filter((one) => !sameBookmark(one, mark)))
  }
  moved(from: string, to: string, root = this.root(), into: string | null = root) {
    if (root === null || from === to) return
    const move = moving(from, to, root, into)
    if (!move.was) return
    const pathOf = (one: Bookmark) => (POINTS_AT_A_FILE.has(one.kind) ? fileOf(one) : null)
    if (!move.across) {
      this.edit(root, (list) => {
        const next = list.map((one) => carried([one], move, pathOf, refiled).went[0] ?? one)
        return sameList(list, next) ? list : mergeBookmarks([], next)
      })
      return
    }
    let gone: Bookmark[] = []
    this.edit(root, (list) => {
      const { left, went } = carried(list, move, pathOf, refiled)
      gone = went
      return left.length < list.length ? left : list
    })
    if (gone.length) this.edit(move.there, (list) => mergeBookmarks(list, gone))
  }
  gone(path: string, root = this.root(), back?: string) {
    if (root === null || !back) return
    const top = relativeTo(root, path)
    const graves = this.of(root).flatMap((mark, at) => {
      const rest = top && POINTS_AT_A_FILE.has(mark.kind) ? within(top, fileOf(mark), root) : null
      return rest === null ? [] : [{ at, rest, mark }]
    })
    if (!graves.length) return
    this.buried.put(back, graves)
    this.edit(root, (list) => list.filter((one) => !graves.some(({ mark }) => sameBookmark(one, mark))))
  }
  cameBack(path: string, root = this.root(), back?: string) {
    if (root === null || !back) return
    const top = relativeTo(root, path)
    const graves = this.buried.take(back) ?? []
    if (!top || !graves.length) return
    this.edit(root, (list) =>
      graves.reduce((held, { at, rest, mark }) => {
        const one = refiled(mark, rest ? `${top}/${rest}` : top)
        return holds(held, one) || held.length >= MOST_BOOKMARKS ? held : [...held.slice(0, at), one, ...held.slice(at)]
      }, list),
    )
  }
  override forget() {
    return undefined
  }
  forEntry(entry: { path: string; is_dir: boolean }): Bookmark | null {
    const root = this.root()
    if (root === null || !within(root, entry.path)) return null
    return { kind: entry.is_dir ? 'folder' : 'note', path: relativeTo(root, entry.path), text: '' }
  }
  forHeading(note: string | null, text: string): Bookmark | null {
    const words = text.trim()
    if (!note || !words) return null
    return { kind: 'heading', path: note, text: words }
  }
  forBlock(note: string | null, target: string, words: string): Bookmark | null {
    const said = target.trim()
    const label = words.trim()
    if (!note || !said.startsWith('#')) return null
    return { kind: 'block', path: `${note}${said}`, text: label || said }
  }
  forSearch(query: string): Bookmark | null {
    const words = query.trim()
    return words ? { kind: 'search', path: '', text: words } : null
  }
  forGraph(name: string, settings: unknown): Bookmark | null {
    const words = name.trim()
    if (!words) return null
    const view = JSON.stringify(settings)
    if (view.length > LONGEST_VIEW) return null
    return { kind: 'graph', path: '', text: words, view }
  }
  adopt(root: string, theirs: Bookmark[], accountId: string): Promise<void> {
    return this.meets(root, { bookmarks: theirs }, accountId)
  }
  put(root: string, given: readonly Bookmark[]) {
    this.turn(root, this.of(root), given)
  }
  turn(root: string, from: readonly Bookmark[], to: readonly Bookmark[]) {
    this.edit(root, (list) => turned(list, from, to))
  }
  private edit(root: string, make: (list: Bookmark[]) => Bookmark[]) {
    this.mine(root, ({ list }) => {
      const next = make(list)
      return next !== list && this.ids ? { list: located(root, next, this.ids, { moves: false }) } : { list: next }
    })
  }
  protected heard(root: string, { bookmarks }: Said) {
    const list = bookmarkList(bookmarks)
    return { list: this.ids ? located(root, list, this.ids) : list }
  }
  protected send(calls: Calls, by: By, spaceId: string, { list }: List, was: Said) {
    return calls.saveBookmarks(by, spaceId, list, was)
  }
}

import {
  andAbove,
  isBoolean,
  isNumber,
  isString,
  joinPath,
  Kept,
  KeptSwitch,
  recordOf,
  stringList,
  without,
  withOrWithout,
  movedTo,
  pathKeyAs,
  pathKeys,
  samePath,
  within,
  withinSpace,
} from '../../platform/src/api'
import { type FileOp, outlives } from '../../file-ops/src/api'

const RECENT_KEY = 'orden:recent'
const READING_KEY = 'orden:reading'
const ICONS_KEY = 'orden:icons'
const ICON_TINTS_KEY = 'orden:icon-tints'
const EXPANDED_KEY = 'orden:expanded'
const LIST_AT_KEY = 'orden:list-at'
const TAGS_KEY = 'orden:expanded-tags'
const RECENT_LIMIT = 15
const READING_LIMIT = 1000
const SETTLING = 400
const booleans = (saved: unknown) => recordOf(saved, isBoolean)
const strings = (saved: unknown) => recordOf(saved, isString)
function wentOrCame({ op, path, root, back }: Exclude<FileOp, { op: 'moved' }>): [string | null, string] {
  if (!back) return [null, path]
  const trashed = joinPath(root ?? path, `.trash/${back}`)
  return op === 'removed' ? [path, trashed] : [trashed, path]
}
export class DeviceView {
  private readonly kept = {
    recent: new Kept<string[]>(RECENT_KEY, (saved) => stringList(saved) ?? []),
    reading: new Kept<string[]>(READING_KEY, (saved) => stringList(saved) ?? []),
    expanded: new Kept(EXPANDED_KEY, booleans),
    listScroll: new Kept(LIST_AT_KEY, (saved) => recordOf(saved, isNumber), { settling: SETTLING }),
    expandedTags: new Kept(TAGS_KEY, booleans),
    icons: new Kept(ICONS_KEY, strings),
    iconTints: new Kept(ICON_TINTS_KEY, strings),
  }
  private readonly follows = new KeptSwitch('orden:pane-follows-pointer', 'on', 'off', true)
  constructor() {
    this.reread()
  }
  get paneFollowsPointer(): boolean {
    return this.follows.on
  }
  get recent(): string[] {
    return this.kept.recent.value
  }
  get expanded(): Record<string, boolean> {
    return this.kept.expanded.value
  }
  get listScroll(): Record<string, number> {
    return this.kept.listScroll.value
  }
  get expandedTags(): Record<string, boolean> {
    return this.kept.expandedTags.value
  }
  get icons(): Record<string, string> {
    return this.kept.icons.value
  }
  get iconTints(): Record<string, string> {
    return this.kept.iconTints.value
  }
  reread(): void {
    for (const one of Object.values(this.kept)) one.reread()
  }
  remember(path: string) {
    this.kept.recent.change((recent) =>
      [path, ...recent.filter((entry) => !samePath(entry, path))].slice(0, RECENT_LIMIT),
    )
    void import('../../matching/src/api').then((one) => one.frecency.use(`note:${path}`))
  }
  unremember(path: string) {
    this.kept.recent.change((recent) => recent.filter((entry) => !samePath(entry, path)))
  }
  private readonly readingAt = $derived(
    pathKeys(this.kept.reading.value.flatMap((path) => andAbove(pathKeyAs(path, true)))),
  )
  opensReading(path: string | null): boolean {
    return this.kept.reading.value.some((one) => samePath(one, path))
  }
  lastReading(path: string, reading: boolean) {
    this.kept.reading.change((held) =>
      [...(reading ? [path] : []), ...held.filter((one) => !samePath(one, path))].slice(0, READING_LIMIT),
    )
  }
  readingFollows(op: FileOp) {
    const [from, to] = op.op === 'moved' ? [op.from, op.to] : wentOrCame(op)
    if (![from, to].some((path) => path !== null && this.readingAt.has(pathKeyAs(path, true)))) return
    this.kept.reading.change((held) =>
      held.flatMap((path) => {
        const moved = from === null ? null : movedTo(path, from, to)
        return moved ?? (op.outside || within(to, path) === null ? path : [])
      }),
    )
  }
  isExpanded(path: string): boolean {
    return this.expanded[path] === true
  }
  toggleFolder(path: string) {
    this.kept.expanded.change((open) => withOrWithout(open, path, open[path] === true ? null : true))
  }
  followPointer(on: boolean) {
    this.follows.set(on)
  }
  listAt(root: string): number {
    return this.listScroll[root] ?? 0
  }
  setListAt(root: string, at: number) {
    const round = Math.max(0, Math.round(at))
    if (this.listScroll[root] === round) return
    this.kept.listScroll.change((held) => ({ ...held, [root]: round }))
  }
  follow(op: FileOp) {
    this.forget(op)
    if (op.op !== 'moved') return
    if (op.kind === 'space') {
      this.moveIcon(op.from, op.to)
      const at = this.listScroll[op.from]
      if (at !== undefined) this.kept.listScroll.change((held) => ({ ...without(held, op.from), [op.to]: at }))
    }
    const moved = (path: string) => movedTo(path, op.from, op.to) ?? path
    if (this.recent.some((path) => moved(path) !== path)) this.kept.recent.change((recent) => recent.map(moved))
    this.reopen(moved)
  }
  private forget(op: FileOp) {
    if (op.op !== 'removed') return
    this.reopen((path) => (within(op.path, path) === null ? path : null))
    if (outlives(op, op.path)) return
    const stays = (path: string) => outlives(op, path)
    this.kept.recent.change((recent) => recent.filter(stays))
    void import('../../matching/src/api').then((one) => one.frecency.keepNotes(stays))
  }
  keepOpen(root: string, spelled: (path: string) => string | null) {
    this.reopen((path) => (withinSpace(root, path) === null ? path : spelled(path)))
  }
  private reopen(now: (path: string) => string | null) {
    if (Object.keys(this.expanded).every((path) => now(path) === path)) return
    this.kept.expanded.change((open) =>
      Object.fromEntries(
        Object.keys(open)
          .map(now)
          .flatMap((path) => (path === null ? [] : [[path, true]])),
      ),
    )
  }
  isTagOpen(path: string): boolean {
    return this.expandedTags[path] === true
  }
  toggleTag(path: string) {
    this.kept.expandedTags.change((open) => withOrWithout(open, path, open[path] === true ? null : true))
  }
  expand(path: string) {
    if (!this.isExpanded(path)) this.kept.expanded.change((open) => ({ ...open, [path]: true }))
  }
  foldUnder(root: string) {
    this.keepOpen(root, () => null)
  }
  iconOf(root: string): string | null {
    return this.icons[root] ?? null
  }
  tintOf(root: string): string | null {
    return this.iconTints[root] ?? null
  }
  setIcon(root: string, name: string | null, tint: string | null = null) {
    this.kept.icons.change((icons) => withOrWithout(icons, root, name))
    this.kept.iconTints.change((tints) => withOrWithout(tints, root, name === null ? null : tint))
  }
  applyIcon(root: string, name: string | null, tint?: string | null): string | null {
    const mine = this.tintOf(root)
    const said = tint !== undefined
    const colour = said ? tint : mine
    const unsaid = said || name === null ? null : mine
    if (this.iconOf(root) !== name || mine !== colour) this.setIcon(root, name, colour)
    return unsaid
  }
  private moveIcon(from: string, to: string) {
    const icon = this.icons[from]
    if (!icon || from === to) return
    this.kept.icons.change((icons) => ({ ...without(icons, from), [to]: icon }))
    const tint = this.iconTints[from]
    if (tint) this.kept.iconTints.change((tints) => ({ ...without(tints, from), [to]: tint }))
  }
}

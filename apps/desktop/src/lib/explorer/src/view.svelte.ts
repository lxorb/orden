import { message } from '../../ui-kit/src/api'
import { nameOf, samePath, sinceNow, waited, whenQuiet, quietly } from '../../platform/src/api'
import type { Tab } from '../../documents/src/api'
import { workspace } from '../../workspace/src/api'
import { type Entry, type Listing, listFolder, watchFolder } from './commands'
import { folderName, parentOf } from './crumbs'
import { type Now, onWent, renamed, renamesIn, under, type Went, whereNow } from './follow'
import { filtered, ordered, type Sort, sortShown } from './order'
import { type How, NOTHING, type Picked, pickedAfter, pickedAll, pickedAt, pickedOnly } from './picked'
import { places } from './places.svelte'
import { explorerPrefs } from './prefs.svelte'
import { Search } from './search.svelte'
import { folderIn, readSpec, type Spec, specAt, steppedBack, steppedForward, wentTo, writeSpec } from './spec'

type Next = (listed: string) => Spec
interface Wanted {
  path: string
  naming: boolean
}
export class ExplorerView {
  readonly tab: Tab
  listing = $state.raw<Listing | null>(null)
  wrong = $state<string | null>(null)
  picked = $state.raw<Picked>(NOTHING)
  renaming = $state<string | null>(null)
  renamingMany = $state.raw<string[] | null>(null)
  said = $state<string | null>(null)
  #saying: ReturnType<typeof setTimeout> | undefined
  filter = $state('')
  search = $state.raw<Search | null>(null)
  readonly sort = $derived<Sort>(sortShown(explorerPrefs.sort, !!this.search))
  readonly #sorted = $derived<Entry[]>(
    this.listing ? ordered(this.listing.entries, this.sort, explorerPrefs.hidden) : [],
  )
  readonly rows = $derived<Entry[]>(
    this.search ? ordered(this.search.found, this.sort, true) : filtered(this.#sorted, this.filter),
  )
  readonly names = $derived(this.rows.map((one) => one.name))
  #watching: { at: string; folder: string; stop: () => void } | null = null
  #told: Went[] = []
  #drawn = 0
  readonly #soon = whenQuiet(() => this.#catchUp(), 40, 200)
  #going = false
  #now: Promise<number> | null = null
  #next: Promise<unknown> | null = null
  #wanted: Wanted | null = null
  #alive = false
  #turned = false
  constructor(tab: Tab) {
    this.tab = tab
  }
  get spec(): Spec | null {
    return readSpec(this.tab.doc)
  }
  get folder(): string | null {
    return this.spec?.folder ?? null
  }
  async appear() {
    this.#alive = true
    const twin = this.#turned ? workspace.twinOf(this.tab.id) : null
    this.#turned = false
    const moved = twin && folderIn(twin.doc)
    if (moved && !samePath(moved, this.folder)) return this.go(moved)
    if (this.listing) {
      this.#watch(this.listing.path)
      await this.reload()
      return
    }
    const folder = this.folder ?? (await places.home())
    if (folder) await this.#show(folder, (listed) => this.spec ?? wentTo(null, listed), this.#wanted)
    else this.wrong = message(null, 'could not read this folder')
  }
  tuck() {
    this.#turned = true
  }
  async go(folder: string) {
    await this.#show(folder, (listed) => wentTo(this.spec, listed))
  }
  async back() {
    await this.#step(steppedBack)
  }
  async forward() {
    await this.#step(steppedForward)
  }
  async #step(by: (spec: Spec) => Spec | null) {
    const spec = this.spec && by(this.spec)
    if (spec) await this.#show(spec.folder, () => specAt(spec, whereNow(this.#told)))
  }
  async up() {
    const here = this.folder
    const above = here ? parentOf(here) : null
    if (here && above) await this.#show(above, (listed) => wentTo(this.spec, listed), { path: here, naming: false })
  }
  get canGoBack(): boolean {
    return !!this.spec?.back.length
  }
  get canGoForward(): boolean {
    return !!this.spec?.ahead.length
  }
  get canGoUp(): boolean {
    return this.folder !== null && parentOf(this.folder) !== null
  }
  get #root(): string {
    return this.search?.root ?? this.listing?.path ?? this.folder ?? ''
  }
  pathOf(name: string): string {
    return under(this.#root, name)
  }
  pick(name: string, how: How) {
    this.picked = pickedAt(this.picked, this.names, name, how)
  }
  pickNames(names: readonly string[]) {
    this.picked = pickedOnly(names)
  }
  pickAll() {
    this.picked = pickedAll(this.picked, this.names)
  }
  pickNone() {
    this.picked = { ...NOTHING, cursor: this.picked.cursor }
  }
  pickPath(path: string, naming = false) {
    this.#wanted = { path, naming }
    this.#pickWanted()
  }
  #pickWanted() {
    const { path, naming } = this.#wanted ?? {}
    const name = path && nameOf(path)
    if (!name || !this.listing?.entries.some((one) => one.name === name)) return
    if (!samePath(under(this.listing.path, name), path)) return
    this.#wanted = null
    if (!this.names.includes(name)) this.showWhole()
    this.pick(name, 'one')
    if (naming) this.renaming = name
  }
  get chosen(): string[] {
    this.#catchUp()
    return this.names.filter((one) => this.picked.names.has(one)).map((one) => this.pathOf(one))
  }
  searchBelow(query: string) {
    const root = this.listing?.path
    if (!root || !query.trim()) return
    this.endSearch()
    this.search = new Search(root, query)
    this.picked = NOTHING
    this.search
      .run(explorerPrefs.hidden)
      .catch((error: unknown) => this.tell(message(error, 'could not read this folder')))
  }
  endSearch() {
    if (!this.search) return
    this.search.stop()
    this.search = null
    this.picked = NOTHING
    this.renaming = null
  }
  showWhole() {
    this.filter = ''
    this.endSearch()
  }
  readonly tell = (said: string) => {
    this.said = said
    clearTimeout(this.#saying)
    this.#saying = setTimeout(() => (this.said = null), SAID_FOR)
  }
  stop() {
    this.#alive = false
    this.#unwatch()
  }
  #unwatch() {
    this.#watching?.stop()
    this.#watching = null
  }
  #watch(at: string, folder = at) {
    const now = this.#watching
    if (!this.#alive || (now && samePath(now.at, at) && samePath(now.folder, folder))) return
    this.#unwatch()
    this.#watching = { at, folder, stop: watchFolder(folder, () => void this.reload(), at) }
  }
  reload(): Promise<unknown> {
    this.#catchUp()
    if (this.#next) return this.#next
    if (!this.#now) return (this.#now = this.#readAgain().finally(() => (this.#now = null)))
    return (this.#next = this.#now.then(waited).then(() => {
      this.#next = null
      return this.reload()
    }))
  }
  async #readAgain(): Promise<number> {
    const passed = sinceNow()
    const folder = this.folder
    if (folder && !this.#going) await this.#read(folder, (listing) => this.#take(listing))
    return Math.min(passed(), MOST_REST)
  }
  async #show(folder: string, next: Next, wanted: Wanted | null = null) {
    this.#going = true
    this.#now = this.#next = null
    this.#unwatch()
    this.#wanted = wanted
    await this.#read(
      folder,
      (listing) => {
        this.#going = false
        if (!this.listing || !samePath(listing.path, this.listing.path)) this.#leave()
        this.#settle(next(listing.path))
        this.#take(listing)
      },
      () => {
        this.#going = false
        this.#leave()
        this.listing = null
        this.#settle(next(folder))
      },
    )
  }
  async #read(folder: string, land: (listing: Listing) => void, missed?: () => void) {
    this.#catchUp()
    const told: Went[] = (this.#told = [])
    this.#drawn = 0
    const asked = listFolder(folder)
    const lands = (listing: Listing) => {
      if (told !== this.#told) return
      this.#catchUp()
      land(told.length ? listingAfter(listing, told, whereNow(told)) : listing)
    }
    try {
      lands(await inTime(asked))
    } catch (error) {
      if (told !== this.#told) return
      const above = parentOf(folder)
      if (above) this.#watch(above, folder)
      else this.#unwatch()
      const unanswered = error instanceof Unanswered
      this.wrong = unanswered ? `${folderName(folder)} did not answer.` : message(error, 'could not read this folder')
      missed?.()
      if (unanswered) void asked.then(lands, quietly)
    }
  }
  #leave() {
    this.picked = NOTHING
    this.renaming = null
    this.renamingMany = null
    this.showWhole()
  }
  #settle(spec: Spec) {
    this.tab.name = folderName(spec.folder)
    this.tab.note.replace(writeSpec(spec), false)
    workspace.scheduleSession()
  }
  #take(listing: Listing) {
    this.wrong = null
    this.#keepPicked(() => (this.listing = listing))
    this.#pickWanted()
    this.#watch(listing.path)
  }
  #keepPicked(change: () => void, rename: Now = (name) => name) {
    const before = this.names
    change()
    this.picked = pickedAfter(this.picked, before, this.names, rename)
    const naming = this.renaming === null ? null : rename(this.renaming)
    this.renaming = naming !== null && this.names.includes(naming) ? naming : null
  }
  follow(all: readonly Went[], now: Now) {
    const spec = this.spec
    const moved = spec && specAt(spec, now)
    if (moved && writeSpec(moved) !== writeSpec(spec)) this.#settle(moved)
    const many = this.renamingMany?.flatMap((one) => now(one) ?? [])
    this.renamingMany = many?.length ? many : null
    for (const one of all) this.#told.push(one)
    this.#soon()
  }
  #catchUp() {
    const all = this.#told.slice(this.#drawn)
    this.#drawn = this.#told.length
    const { listing, search } = this
    if (!listing || !all.length) return
    const now = whereNow(all)
    const next = listingAfter(listing, all, now)
    const had = this.picked.names.size
    const rename = renamesIn(this.#root, all, now, !!search)
    this.#keepPicked(() => {
      this.listing = next
      search?.follow(all, now)
    }, rename)
    const { names, cursor } = this.picked
    if (had && !names.size && cursor !== null) this.pick(cursor, 'one')
    if (samePath(next.path, listing.path)) return
    this.#watch(next.path)
    void this.reload()
  }
}
const listingAfter = (listing: Listing, all: readonly Went[], now: Now): Listing => ({
  ...listing,
  path: now(listing.path) ?? listing.path,
  entries: renamed(listing.entries, renamesIn(listing.path, all, now, false)),
})
const SAID_FOR = 6000
const MOST_REST = 2000
export const LIST_WAIT = 8000
class Unanswered extends Error {}
function inTime(asked: Promise<Listing>): Promise<Listing> {
  let late: ReturnType<typeof setTimeout> | undefined
  const gaveUp = new Promise<never>((_, failed) => {
    late = setTimeout(() => failed(new Unanswered()), LIST_WAIT)
  })
  return Promise.race([asked, gaveUp]).finally(() => clearTimeout(late))
}
const views = new WeakMap<Tab, ExplorerView>()
export function viewOf(tab: Tab): ExplorerView {
  const view = views.get(tab) ?? new ExplorerView(tab)
  views.set(tab, view)
  return view
}
const explorers = () => workspace.tabs.filter((tab) => tab.kind === 'explorer')
onWent((all, now) => {
  for (const tab of explorers()) viewOf(tab).follow(all, now)
})
export function relistAll() {
  for (const tab of explorers()) void views.get(tab)?.reload()
}

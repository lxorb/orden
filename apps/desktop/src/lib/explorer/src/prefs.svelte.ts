import { isRecord, Kept } from '../../platform/src/api'
import { firstDown, SORT_KEYS, type Sort, type SortKey } from './order'

type View = 'list' | 'grid' | 'columns'
interface Prefs {
  sort: Sort
  hidden: boolean
  places: boolean
  view: View
  preview: boolean
}
function read(saved: unknown): Prefs {
  const kept = isRecord(saved) ? saved : {}
  const sort = isRecord(kept.sort) ? kept.sort : {}
  const key = SORT_KEYS.find((one) => one === sort.key)
  return {
    sort: key ? { key, down: sort.down === true } : { key: 'name', down: false },
    hidden: kept.hidden === true,
    places: kept.places !== false,
    view: kept.view === 'grid' || kept.view === 'columns' ? kept.view : 'list',
    preview: kept.preview === true,
  }
}
class ExplorerPrefs {
  private readonly kept = new Kept('orden:explorer', read)
  get sort(): Sort {
    return this.kept.value.sort
  }
  get hidden(): boolean {
    return this.kept.value.hidden
  }
  get places(): boolean {
    return this.kept.value.places
  }
  get view(): View {
    return this.kept.value.view
  }
  get preview(): boolean {
    return this.kept.value.preview
  }
  sortBy(key: SortKey) {
    this.keep(({ sort }) => ({ sort: { key, down: sort.key === key ? !sort.down : firstDown(key) } }))
  }
  sortOn(key: SortKey) {
    this.keep(({ sort }) => ({ sort: { key, down: sort.key === key ? sort.down : firstDown(key) } }))
  }
  sortTurned(down: boolean) {
    this.keep(({ sort }) => ({ sort: { key: sort.key, down } }))
  }
  toggleHidden() {
    this.keep(({ hidden }) => ({ hidden: !hidden }))
  }
  togglePlaces() {
    this.keep(({ places }) => ({ places: !places }))
  }
  togglePreview() {
    this.keep(({ preview }) => ({ preview: !preview }))
  }
  show(view: View) {
    this.keep(() => ({ view }))
  }
  private keep(make: (held: Prefs) => Partial<Prefs>) {
    this.kept.change((held) => ({ ...held, ...make(held) }))
  }
}
export const explorerPrefs = new ExplorerPrefs()

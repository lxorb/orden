import { isRecord, Kept } from '../../platform/src/api'
import { firstDown, SORT_KEYS, type Sort, type SortKey } from './order'

interface Prefs {
  sort: Sort
  hidden: boolean
  places: boolean
  view: 'list' | 'grid' | 'columns'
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
const kept = new Kept('orden:explorer', read)
const keep = (make: (held: Prefs) => Partial<Prefs>) => kept.change((held) => ({ ...held, ...make(held) }))
const sortTo = (down: (sort: Sort, key: SortKey) => boolean) => (key: SortKey) =>
  keep(({ sort }) => ({ sort: { key, down: sort.key === key ? down(sort, key) : firstDown(key) } }))
export const explorerPrefs = {
  get sort() {
    return kept.value.sort
  },
  get hidden() {
    return kept.value.hidden
  },
  get places() {
    return kept.value.places
  },
  get view() {
    return kept.value.view
  },
  get preview() {
    return kept.value.preview
  },
  sortBy: sortTo((sort) => !sort.down),
  sortOn: sortTo((sort) => sort.down),
  sortTurned: (down: boolean) => keep(({ sort }) => ({ sort: { key: sort.key, down } })),
  toggle: (what: 'hidden' | 'places' | 'preview') => keep((held) => ({ [what]: !held[what] })),
  show: (view: Prefs['view']) => keep(() => ({ view })),
}

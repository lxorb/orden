import { turned, unlike } from '@orden/contracts'
import { asRecord, isBoolean, isNumber, isRecord, isString } from '../../platform/src/api'
import { SharedBySpace } from './shared'

const STORAGE_KEY = 'orden:graph'
export const MOST_GROUPS = 6
const LONGEST_QUERY = 200
const SETTLING = 700
export const DIALS = {
  spread: { least: 0.25, most: 4, step: 0.25 },
  distance: { least: 12, most: 96, step: 4 },
  push: { least: 40, most: 400, step: 10 },
  lines: { least: 1, most: 3, step: 1 },
  fade: { least: 0.25, most: 4, step: 0.25 },
  depth: { least: 1, most: 5, step: 1 },
}
export type Dial = keyof typeof DIALS
interface ColourGroup {
  query: string
  colour: number
}
export interface GraphSettings {
  filter: string
  orphans: boolean
  attachments: boolean
  groups: ColourGroup[]
  spread: number
  gather: boolean
  distance: number
  push: number
  arrows: boolean
  sized: boolean
  lines: number
  fade: number
  depth: number
}
export const DEFAULT_GRAPH: GraphSettings = {
  filter: '',
  orphans: true,
  attachments: false,
  groups: [],
  spread: 1,
  gather: true,
  distance: 36,
  push: 150,
  arrows: false,
  sized: true,
  lines: 2,
  fade: 1,
  depth: 1,
}
const within = (value: number, { least, most, step }: (typeof DIALS)[Dial]) => {
  const held = Math.min(most, Math.max(least, value))
  return step < 1 ? held : Math.round(held)
}
const COLOURS = { least: 1, most: MOST_GROUPS, step: 1 }
function groupsOf(value: unknown): ColourGroup[] {
  if (!Array.isArray(value)) return []
  const groups = value.flatMap((one: unknown) =>
    isRecord(one) && isString(one.query)
      ? [{ query: one.query.slice(0, LONGEST_QUERY), colour: within(isNumber(one.colour) ? one.colour : 1, COLOURS) }]
      : [],
  )
  return groups.slice(0, MOST_GROUPS)
}
export function graphSettingsOf(value: unknown): GraphSettings {
  const said = asRecord(value)
  const dial = (name: Dial) => {
    const one = said[name]
    return isNumber(one) ? within(one, DIALS[name]) : DEFAULT_GRAPH[name]
  }
  const on = (name: 'orphans' | 'attachments' | 'gather' | 'arrows' | 'sized') => {
    const one = said[name]
    return isBoolean(one) ? one : DEFAULT_GRAPH[name]
  }
  return {
    filter: isString(said.filter) ? said.filter.slice(0, LONGEST_QUERY) : DEFAULT_GRAPH.filter,
    orphans: on('orphans'),
    attachments: on('attachments'),
    groups: groupsOf(said.groups),
    spread: dial('spread'),
    gather: on('gather'),
    distance: dial('distance'),
    push: dial('push'),
    arrows: on('arrows'),
    sized: on('sized'),
    lines: dial('lines'),
    fade: dial('fade'),
    depth: dial('depth'),
  }
}
interface Settings {
  settings: GraphSettings
}
export class SpaceGraphSettings extends SharedBySpace<Settings> {
  constructor(private readonly root: () => string | null) {
    super(
      STORAGE_KEY,
      { settings: ['graph', graphSettingsOf] },
      {
        sending: SETTLING,
        fold: (theirs, mine, unsent, base) =>
          base
            ? { settings: graphSettingsOf(turned({ ...mine.settings }, { ...base.settings }, { ...theirs.settings })) }
            : unsent || !unlike({ ...theirs.settings }, { ...DEFAULT_GRAPH }).length
              ? mine
              : theirs,
      },
    )
  }
  of(root: string): GraphSettings {
    return this.held(root).settings
  }
  get here(): GraphSettings {
    const root = this.root()
    return root === null ? DEFAULT_GRAPH : this.of(root)
  }
  set(change: Partial<GraphSettings>) {
    const root = this.root()
    if (root === null) return
    this.mine(root, ({ settings }) => ({ settings: graphSettingsOf({ ...settings, ...change }) }))
  }
  take(view: string | undefined) {
    if (!view) return
    let parsed: unknown
    try {
      parsed = JSON.parse(view)
    } catch {
      return
    }
    this.set(graphSettingsOf(parsed))
  }
  reset() {
    this.set(DEFAULT_GRAPH)
  }
}

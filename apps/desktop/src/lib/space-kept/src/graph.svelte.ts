import { turned } from '@orden/contracts'
import { isBoolean, isNumber, isRecord, isString } from '../../platform/src/api'
import { NOWHERE } from './by-path'
import type { By, Calls, Said } from './pushing'
import { SharedBySpace } from './shared'

const STORAGE_KEY = 'orden:graph'
export const MOST_GROUPS = 6
const LONGEST_QUERY = 200
const SETTLING = 700
export const LEAST_SPREAD = 0.25
export const MOST_SPREAD = 4
export const LEAST_DISTANCE = 12
export const MOST_DISTANCE = 96
export const LEAST_PUSH = 40
export const MOST_PUSH = 400
export const SHALLOWEST = 1
export const DEEPEST = 5
export const LEAST_FADE = 0.25
export const MOST_FADE = 4
export const LEAST_LINES = 1
export const MOST_LINES = 3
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
function held(value: unknown, least: number, most: number, fallback: number): number {
  if (!isNumber(value)) return fallback
  return Math.min(most, Math.max(least, value))
}
function groupsOf(value: unknown): ColourGroup[] {
  if (!Array.isArray(value)) return []
  const out: ColourGroup[] = []
  for (const one of value) {
    if (out.length >= MOST_GROUPS) break
    if (!isRecord(one) || !isString(one.query)) continue
    out.push({
      query: one.query.slice(0, LONGEST_QUERY),
      colour: Math.round(held(one.colour, 1, MOST_GROUPS, 1)),
    })
  }
  return out
}
export function graphSettingsOf(value: unknown): GraphSettings {
  if (!isRecord(value)) return { ...DEFAULT_GRAPH }
  return {
    filter: isString(value.filter) ? value.filter.slice(0, LONGEST_QUERY) : DEFAULT_GRAPH.filter,
    orphans: isBoolean(value.orphans) ? value.orphans : DEFAULT_GRAPH.orphans,
    attachments: isBoolean(value.attachments) ? value.attachments : DEFAULT_GRAPH.attachments,
    groups: groupsOf(value.groups),
    spread: held(value.spread, LEAST_SPREAD, MOST_SPREAD, DEFAULT_GRAPH.spread),
    gather: isBoolean(value.gather) ? value.gather : DEFAULT_GRAPH.gather,
    distance: Math.round(held(value.distance, LEAST_DISTANCE, MOST_DISTANCE, DEFAULT_GRAPH.distance)),
    push: Math.round(held(value.push, LEAST_PUSH, MOST_PUSH, DEFAULT_GRAPH.push)),
    arrows: isBoolean(value.arrows) ? value.arrows : DEFAULT_GRAPH.arrows,
    sized: isBoolean(value.sized) ? value.sized : DEFAULT_GRAPH.sized,
    lines: Math.round(held(value.lines, LEAST_LINES, MOST_LINES, DEFAULT_GRAPH.lines)),
    fade: held(value.fade, LEAST_FADE, MOST_FADE, DEFAULT_GRAPH.fade),
    depth: Math.round(held(value.depth, SHALLOWEST, DEEPEST, DEFAULT_GRAPH.depth)),
  }
}
function sameGraph(one: GraphSettings, other: GraphSettings): boolean {
  return JSON.stringify(one) === JSON.stringify(other)
}
interface Settings {
  settings: GraphSettings
}
export class SpaceGraphSettings extends SharedBySpace<Settings> {
  constructor(private readonly root: () => string | null) {
    super(
      STORAGE_KEY,
      (one) => ({ settings: graphSettingsOf(one.settings) }),
      { settings: DEFAULT_GRAPH },
      {
        fold: (theirs, mine, unsent, base) =>
          base
            ? { settings: graphSettingsOf(turned({ ...mine.settings }, { ...base.settings }, { ...theirs.settings })) }
            : unsent || sameGraph(theirs.settings, DEFAULT_GRAPH)
              ? mine
              : theirs,
        same: (one, other) => sameGraph(one.settings, other.settings),
      },
      NOWHERE,
      { saving: SETTLING, sending: SETTLING },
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
  adopt(root: string, theirs: unknown, accountId: string, readOnly = false) {
    void this.meets(root, { graph: theirs }, accountId, readOnly)
  }
  protected heard(_root: string, { graph }: Said) {
    return { settings: graphSettingsOf(graph) }
  }
  protected send(calls: Calls, by: By, spaceId: string, { settings }: Settings, was: Said) {
    return calls.saveGraphSettings(by, spaceId, settings, was)
  }
}

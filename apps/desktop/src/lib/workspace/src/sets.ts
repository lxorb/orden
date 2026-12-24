import { isRecord } from '../../platform/src/api'
import { isPanel, type Layout, readLayout, type Panel } from '../../session/src/api'

export const GLOBAL = 'global'
export function setKey(space: string | null): string {
  return space ?? GLOBAL
}
export function sharedGoesTo(
  spaces: readonly string[],
  owned: ReadonlySet<string>,
  hasSet: (space: string) => boolean,
): string | null {
  return spaces.find((one) => !owned.has(one) && !hasSet(one)) ?? null
}
export type HiddenTabs = 'run' | 'pause' | 'ask'
export function isHiddenTabs(value: unknown): value is HiddenTabs {
  return value === 'run' || value === 'pause' || value === 'ask'
}
export function onLeaving(choice: HiddenTabs, running: number): HiddenTabs {
  return running > 0 ? choice : 'run'
}
export interface SetDraft {
  layout: Layout
  right: Panel | null
}
export interface SetsDraft {
  on: string
  aside: Record<string, SetDraft>
}
export function readSets(value: unknown): SetsDraft | null {
  if (!isRecord(value) || typeof value.on !== 'string' || !isRecord(value.aside)) return null
  const aside: Record<string, SetDraft> = {}
  for (const [key, one] of Object.entries(value.aside)) {
    if (!isRecord(one)) continue
    const layout = readLayout(one.layout)
    if (layout) aside[key] = { layout, right: isPanel(one.right) ? one.right : null }
  }
  return { on: value.on, aside }
}

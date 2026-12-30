export type HiddenTabs = 'run' | 'pause' | 'ask'
export function isHiddenTabs(value: unknown): value is HiddenTabs {
  return value === 'run' || value === 'pause' || value === 'ask'
}
export function onLeaving(choice: HiddenTabs, running: number): HiddenTabs {
  return running > 0 ? choice : 'run'
}

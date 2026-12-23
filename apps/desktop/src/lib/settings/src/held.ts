import type { SettingOption } from '@orden/contracts'
import type { EditorView } from '@orden/editor'
import { DEFAULTS, modes } from '../../modes/src/api'

export const mode = <K extends keyof typeof DEFAULTS>(name: K, view?: EditorView) => ({
  initial: DEFAULTS[name],
  get: () => modes[name],
  set: (value: Parameters<typeof modes.set<K>>[1]) => modes.set(name, value, view),
})
export const kept = (store: { on: boolean; set(on: boolean): void }) => ({
  get: () => store.on,
  set: (on: boolean) => store.set(on),
})
export const labelled = (labels: Record<string, string>): SettingOption[] =>
  Object.entries(labels).map(([value, label]) => ({ value, label }))

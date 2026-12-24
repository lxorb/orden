import type { KeyOverrides } from '@orden/editor'
import type { Platform } from '../../ui-kit/src/api'
export type PresetId = 'default' | 'notion' | 'obsidian' | 'vscode' | 'custom'
const KNOWN: Record<string, PresetId> = {
  default: 'default',
  notion: 'notion',
  obsidian: 'obsidian',
  vscode: 'vscode',
  vim: 'default',
}
export const knownPreset = (value: unknown): PresetId | null =>
  typeof value === 'string' && value ? ((Object.hasOwn(KNOWN, value) ? KNOWN[value] : null) ?? 'custom') : null
export const presetKeys = (
  preset: { readonly keys: KeyOverrides; readonly mac?: KeyOverrides },
  platform: Platform,
): KeyOverrides => ({ ...preset.keys, ...(platform === 'mac' ? preset.mac : {}) })

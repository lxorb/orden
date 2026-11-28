import type { SettingsSectionId } from './shell'

export interface SettingsWindowPort {
  open: boolean
  at: 'access' | null
  historyOpen: boolean
  readonly space: string | null
  show(section?: SettingsSectionId, space?: string | null, landsOnField?: boolean): void
}
export interface SettingsAskPort {
  ask(system: string, said: string): Promise<string | null>
}
export interface SettingsPorts {
  readonly 'settings.window': SettingsWindowPort
  readonly 'settings.ask': SettingsAskPort
}
export const OPENCODE_GROUPS = ['', 'Providers', 'Models', 'While it works', 'Long chats', 'More'] as const
export type OpenCodeGroup = (typeof OPENCODE_GROUPS)[number]

import type { SettingsSectionId } from './shell'

export interface SettingsWindowPort {
  open: boolean
  at: 'access' | null
  historyOpen: boolean
  readonly space: string | null
  show(section?: SettingsSectionId, space?: string | null): void
}
interface SettingsAskPort {
  ask(system: string, said: string): Promise<string | null>
}
export interface SettingsPorts {
  readonly 'settings.window': SettingsWindowPort
  readonly 'settings.ask': SettingsAskPort
}

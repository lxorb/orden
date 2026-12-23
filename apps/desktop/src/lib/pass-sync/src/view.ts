import { jsonIn, oneOf, recordIn } from '@orden/pass/shape'
import { SORTS, TYPE_FILTERS, type Scope, type Sort, type TypeFilter } from './list'

const PAGES = ['items', 'monitor', 'settings', 'links'] as const
export type Page = (typeof PAGES)[number]
export const SETTINGS_TABS = ['general', 'security', 'aliases', 'import', 'export'] as const
export type SettingsTab = (typeof SETTINGS_TABS)[number]
export interface PassView {
  scope: Scope
  filter: TypeFilter
  sort: Sort
  item: string | null
  page: Page
  settingsTab: SettingsTab
}
export const FIRST_VIEW: PassView = {
  scope: { kind: 'all' },
  filter: 'all',
  sort: 'recent',
  item: null,
  page: 'items',
  settingsTab: 'general',
}
function scopeIn(value: unknown): Scope {
  const { kind, vault, folder } = recordIn(value) ?? {}
  if (kind === 'vault' && typeof vault === 'string') {
    return { kind, vault, folder: typeof folder === 'string' ? folder : null }
  }
  return { kind: oneOf(['all', 'trash', 'shared-with-me', 'shared-by-me'], kind, 'all') }
}
export function viewIn(text: string): PassView {
  const value = recordIn(jsonIn(text)) ?? {}
  return {
    scope: scopeIn(value.scope),
    filter: oneOf(TYPE_FILTERS, value.filter, FIRST_VIEW.filter),
    sort: oneOf(SORTS, value.sort, FIRST_VIEW.sort),
    item: typeof value.item === 'string' ? value.item : null,
    page: oneOf(PAGES, value.page, FIRST_VIEW.page),
    settingsTab: oneOf(SETTINGS_TABS, value.settingsTab, FIRST_VIEW.settingsTab),
  }
}
export function writeView(view: PassView): string {
  return JSON.stringify(view)
}

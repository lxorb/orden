import type { PaletteSetting, PaletteSettings } from '@orden/contracts'
import { EditorView } from '@orden/editor'
import type { SettingsSectionId } from '@orden/contracts'
import { settings } from './window.svelte'
import { choicesOf, type Field, type Pane, wordOf } from './fields'
import { landing } from './landing.svelte'
import { places } from './places'
import { preferences } from './preferences'
import { ICONS, sectionGroups } from './sections'
import type { Place } from './settings-search'

const names = (field: Field) => (field.kind === 'swatches' ? [] : choicesOf(field).map((one) => one.label))
function fieldValue(field: Field): string | null {
  const held = field.get()
  if (field.kind === 'slider' || field.kind === 'value') return wordOf(field, held)
  return choicesOf(field).find((one) => one.value === held)?.label ?? null
}
function pressOf(field: Field): (() => void) | null {
  if (field.kind === 'switch') return () => field.set(!field.get())
  if (field.kind === 'value') return () => field.press()
  return null
}
function plain(
  section: SettingsSectionId,
  label: string,
  where: string,
  words: string[],
  row: boolean,
): PaletteSetting {
  return {
    section,
    label,
    where,
    names: [],
    words,
    row,
    icon: ICONS[section] ?? '',
    switched: () => null,
    value: () => null,
    press: null,
  }
}
export function settingRows(
  panes: readonly { id: SettingsSectionId; label: string; title?: string }[],
  generated: readonly Pane[],
  places: readonly Place[],
  settingsWord: string,
): PaletteSetting[] {
  const named = panes.map((one) => ({ id: one.id, name: one.title ?? one.label }))
  const nameOf = (id: SettingsSectionId) => named.find((one) => one.id === id)?.name ?? ''
  const rows = named.map((one) => plain(one.id, one.name, settingsWord, [], false))
  for (const pane of generated) {
    for (const group of pane.groups) {
      for (const field of group.fields) {
        rows.push({
          ...plain(pane.id, field.label, pane.label, [group.title].filter(Boolean), true),
          names: [...names(field), ...(field.words ?? [])],
          switched: () => (field.kind === 'switch' ? field.get() : null),
          value: () => fieldValue(field),
          press: pressOf(field),
        })
      }
    }
  }
  for (const place of places) {
    rows.push(plain(place.section, place.label, nameOf(place.section), place.text.filter(Boolean), true))
  }
  return rows
}
export const paletteSettings: PaletteSettings = {
  rows: (view) =>
    settingRows(
      sectionGroups().flat(),
      preferences(view instanceof EditorView ? view : undefined),
      places(),
      'Settings',
    ),
  show: (section, label) => {
    settings.show(section)
    landing.label = label
  },
}

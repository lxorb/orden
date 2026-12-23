import type { SettingCommon, SettingControl } from '@orden/contracts'
import type { IconNode } from 'lucide'
import type { PairField, SwatchOption } from '../../ui-controls/src/api'

export interface PictureSide {
  label: string
  current: boolean
  picture(): string
  own(): boolean
  focus(): [number, number]
  choose(): void
  remove(): void
  place(x: number, y: number, kept: boolean): void
}
interface Common extends SettingCommon {
  icon?: IconNode
  shows?: (value: string) => string
}
export interface Segment {
  value: string
  label: string
  disabled?: boolean
}
export type { PairField, SwatchOption }
export type Field = Common &
  (
    | SettingControl
    | {
        kind: 'segmented'
        options: Segment[]
        initial?: string
        get(): string
        set(value: string): void
      }
    | {
        kind: 'swatches'
        options: SwatchOption[]
        initial?: string
        get(): string
        set(value: string): void
        pair?: PairField
      }
    | {
        kind: 'picture'
        initial?: string
        get(): string
        set(value: string): void
        sides: PictureSide[]
        more?: { label: string; choose(): void }
      }
  )
export type Value = boolean | number | string
export const choicesOf = (field: Field): readonly Segment[] => ('options' in field ? field.options : [])
export const put = (field: Field, value: Value) => (field as { set(value: Value): void }).set(value)
export function pressOf(field: Field): (() => void) | undefined {
  if (field.kind === 'value') return () => field.press()
  if (field.kind === 'switch' && !field.locked?.()) return () => field.set(!field.get())
}
export function wordOf(field: Field, value: Value): string {
  if (field.kind === 'switch') return value ? 'On' : 'Off'
  if (field.kind === 'slider') return `${String(value)}${field.unit ?? ''}`
  return choicesOf(field).find((one) => one.value === value)?.label ?? String(value)
}
export interface Group {
  title: string
  caption?: string
  fields: Field[]
}
type PaneId =
  'general' | 'sync' | 'editor' | 'kinds' | 'appearance' | 'browser' | 'terminal' | 'experimental' | 'opencode'
export interface Pane {
  id: PaneId
  label: string
  groups: Group[]
}
export const rowsOf = (panes: readonly Pane[]) =>
  panes.flatMap((pane) => pane.groups.flatMap((group) => group.fields.map((field) => ({ pane, group, field }))))

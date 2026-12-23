import { lateParts } from './loading'
import type { SettingsSectionId } from './shell'

export interface SettingOption {
  value: string
  label: string
  note?: string
}
export interface SettingCommon {
  label: string
  hint?: string
  words?: string[]
  key?: string
  member?: string
  check?: (value: string) => string | null
  shown?: () => boolean
}
export type SettingControl =
  | {
      kind: 'switch'
      initial?: boolean
      locked?: () => boolean
      get(): boolean
      set(on: boolean): void
    }
  | {
      kind: 'select'
      options: SettingOption[]
      open?: boolean
      initial?: string
      get(): string
      set(value: string): void
    }
  | {
      kind: 'text'
      placeholder: string
      live?: boolean
      font?: { mono: boolean }
      initial?: string
      get(): string
      set(value: string): void
    }
  | {
      kind: 'slider'
      min: number
      max: number
      step: number
      unit?: string
      initial?: number
      get(): number
      preview?(value: number): void
      set(value: number): void
    }
  | {
      kind: 'value'
      initial?: undefined
      get(): string
      does: string
      button?: boolean
      press(): void
    }
export type SettingField = SettingCommon & SettingControl
export interface SettingFields {
  readonly section: SettingsSectionId
  readonly group: string
  load(): Promise<() => readonly SettingField[]>
}
export interface SettingsPartHost {
  detail(open: boolean): void
}
export interface SettingsPartView {
  show(target: unknown, host: SettingsPartHost): () => void
}
export interface SettingPlace {
  readonly label: string
  readonly text: readonly string[]
}
export interface SettingsPart {
  readonly section: SettingsSectionId
  readonly title?: string
  readonly card: boolean
  readonly order?: number
  shown(): boolean
  places?(): readonly SettingPlace[]
  load(): Promise<SettingsPartView>
}
export interface PaletteVisit {
  readonly url: string
  readonly title: string
  readonly visits: number
  readonly typed: number
  readonly last: number
}
export interface PaletteVisits {
  list(): readonly PaletteVisit[]
  forget(url: string): void
  opened(tab: string, typed: string, url: string): void
}
export interface PaletteHost {
  readonly id: string
  readonly name: string
  readonly also: readonly string[]
  readonly detail: string | null
  readonly group: string | null
  readonly colour: string | null
}
export interface PaletteDestination {
  readonly user: string | null
  readonly hostname: string
  readonly port: number | null
}
export interface PaletteHosts {
  list(): Promise<readonly PaletteHost[]>
  wanted(term: string): { readonly wanted: PaletteDestination; readonly said: string } | null
  open(id: string): void
  openAll(ids: readonly string[]): void
  connect(wanted: PaletteDestination): void
}
export interface PaletteSetting {
  readonly section: SettingsSectionId
  readonly label: string
  readonly where: string
  readonly names: readonly string[]
  readonly words: readonly string[]
  readonly row: boolean
  readonly icon: string
  switched(): boolean | null
  value(): string | null
  readonly press: (() => void) | null
}
export interface PaletteSettings {
  rows(view?: object): readonly PaletteSetting[]
  show(section: SettingsSectionId, label: string | null): void
}
export interface PaletteKinds {
  readonly visits: PaletteVisits
  readonly hosts: PaletteHosts
  readonly settings: PaletteSettings
}
export type PaletteKindId = keyof PaletteKinds
export const NO_VISITS: PaletteVisits = {
  list: () => [],
  forget: () => undefined,
  opened: () => undefined,
}
export const NO_HOSTS: PaletteHosts = {
  list: () => Promise.resolve([]),
  wanted: () => null,
  open: () => undefined,
  openAll: () => undefined,
  connect: () => undefined,
}
export const NO_SETTINGS: PaletteSettings = {
  rows: () => [],
  show: () => undefined,
}
const NONE: PaletteKinds = {
  visits: NO_VISITS,
  hosts: NO_HOSTS,
  settings: NO_SETTINGS,
}
const kinds = lateParts<PaletteKindId, PaletteKinds[PaletteKindId]>()
const fieldSets = lateParts<SettingFields, () => readonly SettingField[]>()
const parts = new Set<SettingsPart>()
const features = new Set<() => Promise<unknown>>()
const featuresLoaded = new WeakSet<() => Promise<unknown>>()
export function registerFeature(load: () => Promise<unknown>): () => void {
  features.add(load)
  return () => void features.delete(load)
}
export const registerPaletteKind: <Id extends PaletteKindId>(
  id: Id,
  load: () => Promise<PaletteKinds[Id]>,
) => () => void = kinds.register
export const paletteKind = <Id extends PaletteKindId>(id: Id): PaletteKinds[Id] =>
  (kinds.now(id) as PaletteKinds[Id] | undefined) ?? NONE[id]
export const registerSettingFields = (fields: SettingFields): (() => void) =>
  fieldSets.register(fields, () => fields.load())
export const settingFieldsIn = (section: SettingsSectionId, group: string): SettingField[] =>
  fieldSets
    .keys()
    .filter((one) => one.section === section && one.group === group)
    .flatMap((one) => [...(fieldSets.now(one)?.() ?? [])])
export function registerSettingsPart(part: SettingsPart): () => void {
  parts.add(part)
  return () => void parts.delete(part)
}
export const settingsPartsIn = (section?: SettingsSectionId): SettingsPart[] =>
  [...parts]
    .filter((one) => section === undefined || one.section === section)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
export async function registered(): Promise<void> {
  await Promise.all(
    [...features]
      .filter((load) => !featuresLoaded.has(load))
      .map((load) =>
        load().then(
          () => void featuresLoaded.add(load),
          () => undefined,
        ),
      ),
  )
  await Promise.all([kinds.loadAll(), fieldSets.loadAll()])
}

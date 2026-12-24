import { theme, type ThemeSetting, type ThemeValue, valueOf } from '../../theme/src/api'

const own = (id: string, label: string, hint: string) => ({ id, label, hint, own: true, paint: () => ({}) })
export function switchSetting(id: string, label: string, hint: string): ThemeSetting {
  return { ...own(id, label, hint), kind: 'switch', initial: true }
}
export function rangeSetting(
  id: string,
  label: string,
  hint: string,
  max: number,
  initial: number,
  unit = '%',
): ThemeSetting {
  return { ...own(id, label, hint), kind: 'range', min: 0, max, step: 1, unit, initial }
}
export function valuesOf(owner: string, settings: ThemeSetting[]): Record<string, ThemeValue> {
  const worn = theme.id === owner ? theme.values : {}
  return Object.fromEntries(settings.map((one) => [one.id, valueOf(one, worn[one.id] ?? theme.keptFor(owner, one.id))]))
}

type LookScheme = 'dark' | 'light' | 'system'
type LookValue = string | number | boolean
type LookValues = Record<string, Record<string, LookValue>>
export interface Look {
  theme: string
  scheme: LookScheme
  values: LookValues
  css?: string
}
const MOST_LOOK_CSS = 32 * 1024
const THEME = /^(?:[a-z0-9][a-z0-9-]{0,38}|file:[^/\\\p{Cc}]{1,64})$/u
const NAME = /^[A-Za-z0-9*:._-]{1,64}$/
function isDrawer(name: string): boolean {
  return NAME.test(name) || THEME.test(name)
}
const SCHEMES: readonly string[] = ['dark', 'light', 'system']
const MOST_DRAWERS = 40
const MOST_VALUES = 40
const LONGEST_VALUE = 200
type Fields = Record<string, unknown>
function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function isValue(value: unknown): value is LookValue {
  if (typeof value === 'string') return value.length <= LONGEST_VALUE
  if (typeof value === 'number') return Number.isFinite(value)
  return typeof value === 'boolean'
}
function isScheme(value: unknown): value is LookScheme {
  return typeof value === 'string' && SCHEMES.includes(value)
}
function valuesIn(value: unknown): LookValues {
  if (!isFields(value)) return {}
  const drawers = Object.entries(value)
    .filter((entry): entry is [string, Fields] => isDrawer(entry[0]) && isFields(entry[1]))
    .slice(0, MOST_DRAWERS)
  return Object.fromEntries(
    drawers.map(([drawer, held]) => [
      drawer,
      Object.fromEntries(
        Object.entries(held)
          .filter((entry): entry is [string, LookValue] => NAME.test(entry[0]) && isValue(entry[1]))
          .slice(0, MOST_VALUES),
      ),
    ]),
  )
}
export function lookIn(value: unknown): Look | null {
  if (!isFields(value)) return null
  const { theme, scheme, css } = value
  if (typeof theme !== 'string' || !THEME.test(theme) || !isScheme(scheme)) return null
  const look: Look = { theme, scheme, values: valuesIn(value.values) }
  if (typeof css === 'string' && css && css.length <= MOST_LOOK_CSS) look.css = css
  return look
}

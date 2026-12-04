export interface AppKey {
  key: string
  code: string
  ctrl: boolean
  shift: boolean
  alt: boolean
  meta: boolean
}
export interface Input {
  type: string
  key: string
  code: string
  control: boolean
  shift: boolean
  alt: boolean
  meta: boolean
  isAutoRepeat: boolean
}
export interface Pressed extends AppKey {
  repeat: boolean
  down: boolean
}
const LETTER = /^[a-z]$/i
const FUNCTION_KEY = /^F([1-9]|1\d|2[0-4])$/
export function readKeys(value: unknown): AppKey[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((one: unknown) => {
    if (typeof one !== 'object' || one === null) return []
    const { key, code, ctrl, shift, alt, meta } = one as Record<string, unknown>
    if (typeof key !== 'string' || typeof code !== 'string') return []
    const read = { key, code, ctrl: ctrl === true, shift: shift === true, alt: alt === true, meta: meta === true }
    return read.ctrl || read.alt || read.meta || FUNCTION_KEY.test(code) ? [read] : []
  })
}
export function placeOf(input: Pick<Input, 'key' | 'code'>): string {
  return LETTER.test(input.key) ? `Key${input.key.toUpperCase()}` : input.code
}
export function pressedOf(keys: readonly AppKey[], input: Input): Pressed | null {
  if (input.type !== 'keyDown' && input.type !== 'keyUp') return null
  const code = placeOf(input)
  const one = keys.find(
    (each) =>
      each.code === code &&
      (each.shift === input.shift || (!each.shift && code.startsWith('Digit'))) &&
      each.ctrl === input.control &&
      each.alt === input.alt &&
      each.meta === input.meta,
  )
  if (!one) return null
  return {
    key: one.key,
    code: one.code,
    ctrl: input.control,
    shift: input.shift,
    alt: input.alt,
    meta: input.meta,
    repeat: input.isAutoRepeat,
    down: input.type === 'keyDown',
  }
}

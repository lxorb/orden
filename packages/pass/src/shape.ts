export const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
export function base64Length(text: string): number | null {
  if (!BASE64.test(text)) return null
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0
  const last = LETTERS.indexOf(text.charAt(text.length - 1 - padding))
  const unused = padding === 2 ? 15 : padding === 1 ? 3 : 0
  if ((last & unused) !== 0) return null
  return (text.length / 4) * 3 - padding
}
export function isBase64(value: unknown, least: number, most = Infinity): value is string {
  if (typeof value !== 'string' || value.length > Math.ceil(most / 3) * 4) return false
  const length = base64Length(value)
  return length !== null && length >= least && length <= most
}
export function isSignPub(value: unknown): value is string {
  return isBase64(value, 65, 65)
}
export function isSignature(value: unknown): value is string {
  return isBase64(value, 64, 64)
}
export function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}
export type Fields = Record<string, unknown>
export function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
export function recordIn(value: unknown): Fields | null {
  return isFields(value) ? value : null
}
export function oneOf<T>(words: readonly T[], value: unknown, fallback: T): T {
  return words.find((one) => one === value) ?? fallback
}
export function jsonIn(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
export function eachIn<T>(value: unknown, read: (one: unknown) => T | null): T[] {
  return Array.isArray(value) ? value.map(read).filter((one) => one !== null) : []
}
export type Reader<T> = (value: unknown) => T
class Malformed extends Error {}
export function refused(): never {
  throw new Malformed()
}
type Shape = Record<string, Reader<unknown>>
type Left<S extends Shape> = { [K in keyof S]: undefined extends ReturnType<S[K]> ? K : never }[keyof S]
type Read<S extends Shape> = { [K in Exclude<keyof S, Left<S>>]: ReturnType<S[K]> } & {
  [K in Left<S>]?: ReturnType<S[K]>
}
export type Of<R extends Reader<unknown>> = Exclude<ReturnType<R>, null>
export const only =
  <T>(is: (value: unknown) => value is T): Reader<T> =>
  (value) =>
    is(value) ? value : refused()
type Single = string | number | boolean | null | undefined
export const orElse =
  <T, F extends Single>(read: Reader<T>, fallback: F): Reader<T | F> =>
  (value) =>
    value === undefined ? fallback : read(value)
export const orRead =
  <T>(read: Reader<T>, raw: unknown): Reader<T> =>
  (value) =>
    read(value === undefined ? raw : value)
export const nullable =
  <T>(read: Reader<T>): Reader<T | null> =>
  (value) =>
    value === null ? null : read(value)
export const maybe = <T>(read: Reader<T>): Reader<T | null> => orElse(nullable(read), null)
export const listOf =
  <T>(read: Reader<T>, most = Infinity): Reader<T[]> =>
  (value) =>
    Array.isArray(value) && value.length <= most ? value.map((one) => read(one)) : refused()
export const shaped =
  <S extends Shape>(shape: S): Reader<Read<S>> =>
  (value) => {
    const raw = recordIn(value) ?? refused()
    const read = Object.entries(shape).map(([key, one]) => [key, one(raw[key])] as const)
    return Object.fromEntries(read.filter(([, one]) => one !== undefined)) as Read<S>
  }
export const where =
  <T>(read: Reader<T>, holds: (value: T) => boolean): Reader<T> =>
  (value) => {
    const one = read(value)
    return holds(one) ? one : refused()
  }
export const orNull =
  <T>(read: Reader<T>): Reader<T | null> =>
  (value) => {
    try {
      return read(value)
    } catch (error) {
      if (error instanceof Malformed) return null
      throw error
    }
  }
export const string = only((value): value is string => typeof value === 'string')
export const flag = only((value): value is boolean => typeof value === 'boolean')
export const count = only(isCount)

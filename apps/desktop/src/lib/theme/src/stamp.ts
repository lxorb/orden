import { isRecord, isString, parsed } from '../../platform/src/api'

const FIELDS = ['id', 'name', 'author', 'version'] as const
export type Stamp = Record<(typeof FIELDS)[number], string>
export const STAMP_LINE = /^\s*\/\*!\s*orden-theme\s*(\{.*?\})\s*\*\//
const fields = (said: (field: keyof Stamp) => string): Stamp => ({
  id: said('id'),
  name: said('name'),
  author: said('author'),
  version: said('version'),
})
export function stamped(stamp: Stamp, css: string): string {
  const clean = fields((field) => stamp[field].replace(/[/*\\]/g, '').replace(/\p{Cc}/gu, ''))
  return `/*! orden-theme ${JSON.stringify(clean).replace(/\//g, '\\/')} */\n${css}\n`
}
export function stampOf(css: string): Stamp | null {
  const said = parsed(STAMP_LINE.exec(css)?.[1] ?? null)
  if (!isRecord(said) || !FIELDS.every((field) => isString(said[field]))) return null
  return fields((field) => String(said[field]))
}

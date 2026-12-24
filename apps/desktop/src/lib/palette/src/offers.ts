import { typedAddress } from '@orden/scan/typed'
import { shownAddress, visitKey } from '@orden/scan/visits'
import { nameFault, nameToWrite, shownName } from '../../platform/src/api'
import type { NoteToMake, Row } from './kinds'

export function noteToMake(term: string): NoteToMake | null {
  const parts = term
    .split(/[\\/]/)
    .map((part) => part.trim())
    .filter(Boolean)
  const last = parts.pop()
  const refused = (typed: string, extension = '') => nameFault({ typed, extension, taken: [] }) !== null
  if (last === undefined || refused(last, '.md') || parts.some((part) => refused(part))) return null
  return { folder: parts.join('/'), name: nameToWrite(last, '.md') }
}
export function makeable(term: string, taken: ReadonlySet<string>): Row | null {
  const make = noteToMake(term)
  if (!make) return null
  const { folder, name } = make
  if (taken.has((folder ? `${folder}/${name}` : name).toLowerCase())) return null
  return { name: 'make', key: null, kind: 'make', label: shownName(name), where: folder || null, make }
}
export function withOffers(found: readonly Row[], term: string, web: boolean, make: Row | null): Row[] {
  const url = web ? typedAddress(term) : null
  const there = url && visitKey(url)
  const goes =
    !!there && found.some((row) => (row.kind === 'tab' ? row.tab.url : row.kind === 'page' && row.url) === there)
  const address: Row[] =
    url && !goes ? [{ name: 'address', key: null, kind: 'address', label: shownAddress(url), file: 'web', url }] : []
  const written = /^(https?:\/\/|www\.)/i.test(term)
  return [...(written ? address : []), ...found, ...(written ? [] : address), ...(make ? [make] : [])]
}

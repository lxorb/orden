import { pictureLinks, pictureName, pictureSource, picturesMoved } from '@orden/markdown/pictures-written'
import { BASE } from '../../accounts/src/api'
import { decoded, pictureBytes } from '../../platform/src/api'
import { type FoundPicture, keepPicture, picturesFound, uploadsPictures } from '../../workspace/src/api'
import { Refused, type Place } from '../../agent-verbs/src/api'
import { indexOf } from './links'

export interface Carried {
  moved: Map<string, string>
  waiting: string[]
}
async function foundPicture(place: Place, note: string | null, target: string): Promise<FoundPicture | null> {
  const index = await indexOf(place).catch(() => null)
  const { findPicture } = await picturesFound()
  return findPicture(place.space.root, note, target, (name, from) => index?.fileFor(name, from) ?? null)
}
async function fileOf(bytes: Uint8Array, name: string): Promise<File> {
  const { pictureFile } = await picturesFound()
  const file = pictureFile(bytes, name)
  if (typeof file === 'string') throw new Refused('bad_arguments', file)
  return file
}
async function kept(bytes: Uint8Array, name: string, note: string | null, carried: Carried): Promise<string> {
  const stored = await keepPicture(await fileOf(bytes, name), note).catch((error: unknown) => {
    throw new Refused('failed', error instanceof Error ? error.message : String(error))
  })
  if (!stored) throw new Refused('failed', `${name} could not be kept: a note outside a space needs a sign-in`)
  if (!stored.uploaded) carried.waiting.push(stored.address)
  return stored.address
}
const keptAddress = (hash: string, target: string): string =>
  `${BASE}/i/${hash}.${/\.([a-z\d]{1,5})(?:[?#].*)?$/i.exec(target)?.[1]?.toLowerCase() ?? 'png'}`
async function carriedOne(place: Place, note: string | null, target: string, carried: Carried): Promise<boolean> {
  const source = pictureSource(target)
  if (source.kind === 'remote') return true
  if (source.kind === 'kept') {
    const address = target.includes('/i/') ? target : keptAddress(source.hash, target)
    const shown = await pictureBytes(address)
    if (!shown) return false
    const file = (await picturesFound()).pictureFile(new Uint8Array(await shown.arrayBuffer()), pictureName(address))
    if (uploadsPictures() && typeof file !== 'string') {
      const stored = await keepPicture(file, note).catch(() => null)
      if (stored && !stored.uploaded) carried.waiting.push(address)
    }
    if (address !== target) carried.moved.set(target, address)
    return true
  }
  if (source.kind === 'data') {
    const bytes = await decoded(target).catch(() => null)
    if (!bytes?.byteLength) return false
    carried.moved.set(target, await kept(bytes, 'picture', note, carried))
    return true
  }
  const found = await foundPicture(place, note, source.path)
  if (!found) return false
  if (found.inside !== null && !uploadsPictures()) return true
  carried.moved.set(target, await kept(found.bytes, pictureName(source.path), note, carried))
  return true
}
export const pictured = (texts: readonly string[]): boolean => texts.some((one) => pictureLinks(one).length > 0)
export async function carryPictures(
  place: Place,
  note: string | null,
  texts: string[],
  before: string,
): Promise<Carried> {
  const carried: Carried = { moved: new Map(), waiting: [] }
  if (!pictured(texts)) return carried
  const had = new Set(pictureLinks(before).map((one) => one.target))
  const fresh = [...new Set(texts.flatMap((one) => pictureLinks(one).map((link) => link.target)))].filter(
    (one) => !had.has(one),
  )
  const missing: string[] = []
  for (const target of fresh) {
    if (!(await carriedOne(place, note, target, carried))) missing.push(target)
  }
  if (missing.length) {
    const named = missing.map((one) => (one.startsWith('data:') ? 'a data: picture' : one)).join(', ')
    throw new Refused(
      'not_found',
      `nothing was written: these pictures are not in Orden and would show as not found: ${named}. ` +
        'Link each as a picture file in the space or in your working folder, or write it as a data: address, or leave the link out',
    )
  }
  return carried
}
export function moved(words: string, carried: Carried): string {
  return carried.moved.size ? picturesMoved(words, carried.moved) : words
}
export function pictureNotes(carried: Carried): Record<string, unknown> {
  return {
    ...(carried.moved.size ? { pictures: Object.fromEntries(carried.moved) } : {}),
    ...(carried.waiting.length
      ? {
          pictures_waiting: carried.waiting,
          pictures_note:
            'These pictures show on this device and upload as soon as Orden is online again; until then other devices show them as not found.',
        }
      : {}),
  }
}

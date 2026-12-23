import { pictureLinks, pictureName, pictureSource, picturesMoved } from '@orden/markdown/pictures-written'
import { shownPath } from '@orden/markdown/shown'
import { shownHost } from '@orden/scan/web-address'
import { BASE } from '../../accounts/src/api'
import type { AgentAnswer } from '../../automation/src/api'
import { decoded, invoke, isRecord, pictureBytes, reachedAt, withinSpace } from '../../platform/src/api'
import { type FoundPicture, keepPicture, picturesFound, uploadsPictures } from '../../workspace/src/api'
import { answered, asked, type Call, flag, maybe, needScope, Refused, type Place } from '../../agent-verbs/src/api'
import { indexOf } from './links'

export interface Carried {
  moved: Map<string, string>
  waiting: string[]
}
export const nothingCarried = (): Carried => ({ moved: new Map(), waiting: [] })
async function foundPicture(place: Place, note: string | null, target: string): Promise<FoundPicture | null> {
  const index = await indexOf(place).catch(() => null)
  const { findPicture } = await picturesFound()
  const found = await findPicture(place.space.root, note, target, (name, from) => index?.fileFor(name, from) ?? null)
  const inPlace = (path: string) => withinSpace(place.space.root, path) !== null
  return found?.inside && (await reachedAt(inPlace, found.inside)) === null ? null : found
}
async function fileOf(bytes: Uint8Array, name: string): Promise<File> {
  const { pictureFile } = await picturesFound()
  const file = pictureFile(bytes, name)
  if (typeof file === 'string') throw new Refused('bad_arguments', file)
  return file
}
const SIGN_IN =
  'nothing was written: pictures an agent adds are kept in the reader’s Orden account, and no one is signed in on this device'
function signedIn(): void {
  if (!uploadsPictures()) throw new Refused('failed', SIGN_IN)
}
export async function kept(file: File, note: string | null, carried: Carried): Promise<string> {
  signedIn()
  const stored = await keepPicture(file, note).catch((error: unknown) => {
    throw new Refused('failed', error instanceof Error ? error.message : String(error))
  })
  if (!stored?.address.startsWith(`${BASE}/i/`)) {
    throw new Refused('failed', `${file.name} could not be kept: ${SIGN_IN}`)
  }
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
    carried.moved.set(target, await kept(await fileOf(bytes, 'picture'), note, carried))
    return true
  }
  const found = await foundPicture(place, note, source.path)
  if (!found) return false
  carried.moved.set(target, await kept(await fileOf(found.bytes, pictureName(source.path)), note, carried))
  return true
}
export const pictured = (texts: readonly string[]): boolean => texts.some((one) => pictureLinks(one).length > 0)
export async function carryPictures(
  place: Place,
  note: string | null,
  texts: string[],
  before: string,
): Promise<Carried> {
  const carried = nothingCarried()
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
        'Add each with add_picture (its bytes, or a picture file in your working folder), or leave the link out',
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
const MOST_SIDE = 10_000
function side(call: Call, name: string): number | undefined {
  const sent = call.args[name]
  if (sent === undefined || sent === null) return undefined
  const value = Number(sent)
  if (!Number.isInteger(value) || value < 1 || value > MOST_SIDE) {
    throw new Refused('bad_arguments', `${name} is a whole number of pixels from 1 to ${String(MOST_SIDE)}`)
  }
  return value
}
export function sidesAsked(call: Call): { width: number | undefined; height: number | undefined } {
  const width = side(call, 'width')
  const height = side(call, 'height')
  if (height !== undefined && width === undefined) throw new Refused('bad_arguments', 'say width with height')
  return { width, height }
}
export function placeAsked(call: Call, otherwise: Record<string, unknown>): Record<string, unknown> {
  const where = call.args.at ?? otherwise
  if (!isRecord(where)) throw new Refused('bad_arguments', 'at is a place, as edit_note and edit_canvas take it')
  return where
}
const ON_DISK = /^(?:~[\\/]|[a-z]:[\\/]|[\\/])/i
function sourceOf(call: Call): 'data' | 'file' | 'url' | 'clipboard' {
  const given = (['data', 'file', 'url'] as const).filter((one) => maybe(call, one) !== null)
  const [source, ...rest] = flag(call, 'clipboard') ? [...given, 'clipboard' as const] : given
  if (source === undefined || rest.length) {
    throw new Refused('bad_arguments', 'give the picture as one of data, file, url or clipboard: true')
  }
  return source
}
export async function givenPicture(
  call: Call,
  place: Place,
  note: string | null,
  name: string,
): Promise<AgentAnswer | File> {
  signedIn()
  const source = sourceOf(call)
  const adding = `Add a picture to ${shownPath(name)} in ${place.space.name}`
  if (source === 'clipboard') {
    needScope(call, 'clipboard', 'a picture from the clipboard')
    return (await asked(call, null, `${adding} from the clipboard`)) ?? fileOf(await clipboardPicture(), 'picture')
  }
  const said = maybe(call, source) ?? ''
  if (source === 'url') {
    needScope(call, 'network', 'a picture from an address')
    return fromCrate(call, { url: said }, said, `${adding} from ${shownHost(said)}`)
  }
  if (source === 'data') {
    const question = await asked(call, null, adding)
    if (question) return question
    const address = said.startsWith('data:') ? said : `data:application/octet-stream;base64,${said}`
    const bytes = await decoded(address).catch(() => null)
    if (!bytes?.byteLength) throw new Refused('bad_arguments', 'data is not a picture in base64 or a data: address')
    return fileOf(bytes, 'picture')
  }
  const found = await pictureAt(place, note, said)
  if (found) return (await asked(call, null, adding)) ?? fileOf(found, pictureName(said))
  if (!ON_DISK.test(said)) throw new Refused('not_found', `${said} is not a picture in your working folder`)
  needScope(call, 'files', 'a picture outside your working folder')
  return fromCrate(call, { file: said }, said, adding)
}
async function pictureAt(place: Place, note: string | null, said: string): Promise<Uint8Array | null> {
  if (!ON_DISK.test(said) || withinSpace(place.space.root, said) !== null) {
    return (await foundPicture(place, note, said))?.bytes ?? null
  }
  return said.startsWith('~') ? null : (await picturesFound()).workPicture(said)
}
async function fromCrate(
  call: Call,
  from: { file: string } | { url: string },
  said: string,
  adding: string,
): Promise<AgentAnswer | File> {
  const bytes = await crateBytes(call, from)
  if (!(bytes instanceof Uint8Array)) return bytes
  const file = await fileOf(bytes, pictureName(said))
  return (await asked(call, null, adding)) ?? file
}
async function crateBytes(call: Call, from: { file: string } | { url: string }): Promise<AgentAnswer | Uint8Array> {
  const { caller } = call
  const agent = caller.agent === null ? {} : { agent: caller.agent.id, thread: caller.thread, call: caller.call }
  const said = await invoke<unknown>('agents_picture', { ...agent, from }).catch((error: unknown) => {
    throw new Refused('failed', String(error))
  })
  const refused = answered(said)
  if (refused) return refused
  const got = isRecord(said) && isRecord(said.result) ? said.result : {}
  if (typeof got.status === 'number' && (got.status < 200 || got.status > 299)) {
    throw new Refused('failed', `the address answered ${String(got.status)}`)
  }
  if (got.truncated === true) throw new Refused('bad_arguments', 'that picture is larger than 24 MB')
  const body = typeof got.body === 'string' ? got.body : ''
  return got.base64 === true ? decoded(`data:application/octet-stream;base64,${body}`) : new TextEncoder().encode(body)
}
async function clipboardPicture(): Promise<Uint8Array> {
  const items = await navigator.clipboard.read().catch(() => {
    throw new Refused('failed', 'the clipboard could not be read')
  })
  for (const item of items) {
    const type = item.types.find((one) => one.startsWith('image/'))
    if (type) return new Uint8Array(await (await item.getType(type)).arrayBuffer())
  }
  throw new Refused('not_found', 'the clipboard holds no picture')
}

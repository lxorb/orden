import type { Term } from '@orden/online'
import { IMAGE_PART, type ImageKind, inputChunks, MOST_INPUT, INPUT_RATE, type ServerFrame } from '@orden/online/wire'
import { account, ApiError, BASE } from '../../../accounts/src/api'
import { found, inTime, toBase64, isDesktop, isNative, readText, sinceNow, waited } from '../../../platform/src/api'
import type { Said, Source } from '../source'
import { viewport } from '../../../ui-kit/src/api'
import { changeText } from '../../../file-writes/src/api'
import { workspace } from '../../../workspace/src/api'
import { refusedOf, termSession } from './calls'
import { endsLine, Link } from '../../../online-link/src/api'
import { machine } from './machine.svelte'
import { type Build, Opener } from './opening.svelte'
import { sessionIn, wordsFor } from './own'
import { refusalWords } from './words'

const WAIT = 20_000
const LOOKS = { first: 100, most: 2_000 }
const PASS_AT_MOST = 3_000
const ASKS = { first: 250, most: 2_000 }
type At = () => string
async function termIdOf(at: At, left: () => number): Promise<string | null> {
  const { runner } = await import('../../../sync-client/src/api')
  const idNow = async () => {
    const one = await runner.idAt(at())
    return 'id' in one ? one.id : null
  }
  return await found(idNow, { waits: LOOKS, within: left() })
}
async function answeredFor(id: string, at: At, left: () => number): Promise<Term> {
  const { runner } = await import('../../../sync-client/src/api')
  const named = sessionIn(await readText(at()))
  let unknown: unknown
  const once = async () => {
    try {
      return await termSession(id, named)
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error
      unknown = error
      await inTime(runner.passNow(), PASS_AT_MOST)
      return null
    }
  }
  const term = await found(once, { waits: ASKS, within: left() })
  if (!term) throw unknown
  return term
}
async function socketName(at: At, left: () => number): Promise<{ name: string } | { refused: string }> {
  const id = await termIdOf(at, left)
  if (id === null) return { refused: refusalWords('other') }
  try {
    const term = await answeredFor(id, at, left)
    await changeText(workspace, at(), (now) => wordsFor(now, term))
  } catch (error) {
    const why = refusedOf(error)
    if (why === 'list' || why === 'sessions' || why === 'signed-out') return { refused: refusalWords(why) }
  }
  return { name: id }
}
export interface Place {
  tab: () => string
  front: () => boolean
  offer: (url: string) => void
}
const FRAMES_A_SECOND = INPUT_RATE / 2
const LANDS_WITHIN = 20_000
const live = new Set<OnlineSource>()
account.forgetWithSession(() => {
  for (const one of live) one.signedOut()
})
export class OnlineSource implements Source {
  private link: Link | null = null
  private ended = false
  private readonly opener: Opener
  private sent = { second: 0, count: 0 }
  private diskSaid = false
  private told: ((what: Said) => void) | null = null
  private readonly pictures = new Map<string, (path: string | null) => void>()
  constructor(
    private readonly path: () => string | null,
    private readonly words: () => string,
    private readonly device: () => Promise<string>,
    private readonly place: Place,
    build: Build,
  ) {
    this.opener = new Opener(place.tab, build, (url) => this.link?.say({ t: 'callback', url }), place.offer)
  }
  async start(cols: number, rows: number, said: (what: Said) => void): Promise<void> {
    live.add(this)
    this.told = said
    const signIn = account.me
    if (!signIn) {
      said({ refused: refusalWords('signed-out') })
      return
    }
    const path = this.path()
    const unsaved = path === null ? sessionIn(this.words()) : null
    if (path === null && !unsaved) {
      said({ refused: refusalWords('other') })
      return
    }
    const passed = sinceNow()
    const at = () => this.path() ?? path ?? ''
    const found = unsaved ? { name: unsaved } : await socketName(at, () => WAIT - passed())
    if ('refused' in found) {
      said({ refused: found.refused })
      return
    }
    if (this.ended) return
    this.link = new Link(
      found.name,
      { url: BASE, signIn, device: this.device },
      (heard) => {
        if (heard.t === 'out') said({ out: heard.data })
        else if (heard.t === 'open') {
          said({ connected: true })
          if (!machine.known) void machine.refresh()
        } else if (heard.t === 'dropped') {
          this.lostPictures()
          said({ connected: false })
        } else if (heard.t === 'signedout') said({ refused: refusalWords('signed-out') })
        else {
          const what = this.heard(heard)
          if (what) said(what)
        }
      },
      { cols, rows },
    )
  }
  private heard(frame: ServerFrame): Said | null {
    switch (frame.t) {
      case 'screen':
        return { screen: frame.data, cols: frame.cols, rows: frame.rows, restored: frame.restored ?? null }
      case 'size':
        return { size: { cols: frame.cols, rows: frame.rows } }
      case 'program':
        return { program: frame.name, title: frame.title }
      case 'machine':
        machine.heard(frame.state)
        return {
          machine: frame.state === 'awake' && machine.near ? 'near' : frame.state,
          ...(frame.reason ? { reason: frame.reason } : {}),
        }
      case 'link':
        return { link: frame.up }
      case 'role':
        return { typing: frame.type }
      case 'ended':
        return { exit: frame.code }
      case 'refused': {
        if (frame.error === 'role') return { typing: false }
        if (endsLine(frame.error)) this.lostPictures()
        const refused = refusalWords(frame.error)
        return refused && { refused, ...(frame.error === 'gone' ? { gone: true } : {}) }
      }
      case 'browse':
        this.opener.open(frame.url, this.place.front())
        return null
      case 'called':
        this.opener.called(frame.url, frame.status)
        return null
      case 'image':
        this.pictures.get(frame.id)?.(frame.path)
        return null
      case 'note':
        if (frame.note === 'restore') return { note: 'Your home folder could not be restored' }
        if (this.diskSaid) return null
        this.diskSaid = true
        return { note: 'Your machine’s disk is almost full' }
      case 'held':
        return { held: { by: frame.by, since: frame.since, taken: frame.taken } }
      case 'hold':
        return { held: null }
      case 'shell':
      case 'took':
      case 'back':
      case 'people':
      case 'typed':
        return null
    }
  }
  async write(data: string, binary: boolean): Promise<string> {
    const part = binary ? data.slice(0, MOST_INPUT) : (inputChunks(data.slice(0, MOST_INPUT))[0] ?? '')
    const said = binary
      ? this.link?.sayBytes(Uint8Array.from(part, (char) => char.charCodeAt(0) & 0xff))
      : this.link?.say({ t: 'in', data: part })
    if (!said) return data
    await this.paced()
    return data.slice(part.length)
  }
  async image(bytes: Uint8Array, kind: ImageKind): Promise<string> {
    const id = crypto.randomUUID().replace(/-/g, '')
    const landed = new Promise<string | null>((settle) => this.pictures.set(id, settle))
    try {
      for (let at = 0; ; at += IMAGE_PART) {
        const last = at + IMAGE_PART >= bytes.length
        await this.paced()
        const part = toBase64(bytes.subarray(at, at + IMAGE_PART))
        if (!this.link?.say({ t: 'image', id, kind, part, last })) throw new Error('not connected')
        if (last) break
      }
      const path = await Promise.race([landed, waited(LANDS_WITHIN)])
      if (!path) throw new Error('the machine did not take the picture')
      return path
    } finally {
      this.pictures.delete(id)
    }
  }
  private lostPictures(): void {
    for (const settle of this.pictures.values()) settle(null)
  }
  private async paced(): Promise<void> {
    const now = Date.now()
    const second = Math.floor(now / 1000)
    if (second !== this.sent.second) this.sent = { second, count: 0 }
    this.sent.count += 1
    if (this.sent.count >= FRAMES_A_SECOND) await waited((second + 1) * 1000 - now)
  }
  resize(cols: number, rows: number): void {
    this.link?.resize(cols, rows)
  }
  seen(): void {
    // Nothing to acknowledge: the socket is the back pressure (BEHIND in services/machine/src/hold.ts).
  }
  again(): void {
    this.link?.say({ t: 'start' })
  }
  take(): void {
    this.link?.take()
  }
  signedOut(): void {
    this.lostPictures()
    this.link?.close()
    this.link = null
    this.told?.({ refused: refusalWords('signed-out') })
  }
  leave(): void {
    live.delete(this)
    this.ended = true
    this.lostPictures()
    this.opener.end()
    this.link?.close()
    this.link = null
  }
}
export function onlineSource(path: () => string | null, words: () => string, place: Place): OnlineSource {
  return new OnlineSource(path, words, async () => (await import('../../../sync-client/src/api')).deviceId(), place, {
    pages: isDesktop && viewport.device !== 'phone',
    native: isNative,
  })
}
export async function cacheKey(words: string, path: string | null): Promise<string> {
  const session = sessionIn(words) ?? (path === null ? undefined : sessionIn(await readText(path)))
  return session ? `online-${session}` : ''
}

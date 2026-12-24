import type { Term } from '@orden/online'
import { termText } from '@orden/online/term'
import {
  IMAGE_PART,
  type ImageKind,
  inputChunks,
  type Key,
  MOST_INPUT,
  INPUT_RATE,
  type ServerFrame,
} from '@orden/online/wire'
import { account, ApiError, BASE } from '../../../accounts/src/api'
import { found, inTime, toBase64, isDesktop, isNative, readText, waited } from '../../../platform/src/api'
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
async function termIdOf(at: At, until: number): Promise<string | null> {
  const { runner } = await import('../../../sync-client/src/api')
  const idNow = async () => {
    const one = await runner.idAt(at())
    return 'id' in one ? one.id : null
  }
  return await found(idNow, { waits: LOOKS, within: until - Date.now() })
}
async function answeredFor(id: string, at: At, until: number): Promise<Term> {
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
  const term = await found(once, { waits: ASKS, within: until - Date.now() })
  if (!term) throw unknown
  return term
}
async function socketName(at: At, until: number): Promise<{ name: string } | { refused: string }> {
  const other = { refused: refusalWords('other') ?? '' }
  const { sync } = await import('../../../sync-store/src/api')
  if (sync.first) {
    try {
      const held = sessionIn(await readText(at()))
      if (held) return { name: held }
      const made = await termSession(null)
      const { after } = await changeText(workspace, at(), (now) => (sessionIn(now) ? null : termText(made)))
      return { name: sessionIn(after) ?? made.session }
    } catch (error) {
      return { refused: refusalWords(refusedOf(error)) ?? other.refused }
    }
  }
  const id = await termIdOf(at, until)
  if (id === null) return other
  try {
    const term = await answeredFor(id, at, until)
    await changeText(workspace, at(), (now) => wordsFor(now, term))
  } catch (error) {
    const why = refusedOf(error)
    const refused = why === 'list' || why === 'sessions' || why === 'signed-out' ? refusalWords(why) : null
    if (refused !== null) return { refused }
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
      said({ refused: refusalWords('signed-out') ?? '' })
      return
    }
    const path = this.path()
    const unsaved = path === null ? sessionIn(this.words()) : null
    if (path === null && !unsaved) {
      said({ refused: refusalWords('other') ?? '' })
      return
    }
    const found = unsaved ? { name: unsaved } : await socketName(() => this.path() ?? path ?? '', Date.now() + WAIT)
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
        } else if (heard.t === 'signedout') said({ refused: refusalWords('signed-out') ?? '' })
        else this.heard(heard, said)
      },
      { cols, rows },
    )
  }
  private heard(frame: ServerFrame, said: (what: Said) => void): void {
    switch (frame.t) {
      case 'screen':
        said({
          screen: frame.data,
          cols: frame.cols,
          rows: frame.rows,
          restored: frame.restored ?? null,
        })
        return
      case 'size':
        said({ size: { cols: frame.cols, rows: frame.rows } })
        return
      case 'program':
        said({ program: frame.name, title: frame.title })
        return
      case 'machine':
        machine.heard(frame.state)
        said({
          machine: frame.state === 'awake' && machine.near ? 'near' : frame.state,
          ...(frame.reason ? { reason: frame.reason } : {}),
        })
        return
      case 'link':
        said({ link: frame.up })
        return
      case 'role':
        said({ typing: frame.type })
        said({ shell: { is: frame.keys ? 'awaited' : 'plain' } })
        return
      case 'shell':
        said({ shell: frame.id === null ? { is: 'plain' } : { is: 'named', id: frame.id } })
        return
      case 'took':
        said({ took: frame.line, n: frame.n })
        return
      case 'back':
        said({ back: frame.line, n: frame.n })
        return
      case 'ended':
        said({ exit: frame.code })
        return
      case 'refused': {
        if (frame.error === 'role') said({ typing: false })
        if (endsLine(frame.error)) this.lostPictures()
        const words = refusalWords(frame.error)
        if (words) said(frame.error === 'gone' ? { refused: words, gone: true } : { refused: words })
        return
      }
      case 'browse':
        this.opener.open(frame.url, this.place.front())
        return
      case 'called':
        this.opener.called(frame.url, frame.status)
        return
      case 'image':
        this.pictures.get(frame.id)?.(frame.path)
        return
      case 'note':
        if (frame.note === 'restore') said({ note: 'Your home folder could not be restored' })
        else if (!this.diskSaid) {
          this.diskSaid = true
          said({ note: 'Your machine’s disk is almost full' })
        }
        return
      case 'held':
        said({ held: { by: frame.by, since: frame.since, taken: frame.taken } })
        return
      case 'hold':
        said({ held: null })
        return
      case 'people':
      case 'typed':
        return
    }
  }
  piece(data: string, binary: boolean): string {
    return binary ? data.slice(0, MOST_INPUT) : (inputChunks(data.slice(0, MOST_INPUT))[0] ?? '')
  }
  async write(data: string, binary: boolean, key?: Key): Promise<boolean> {
    const said =
      binary && !key
        ? this.link?.sayBytes(Uint8Array.from(data, (char) => char.charCodeAt(0) & 0xff))
        : this.link?.say({ t: 'in', data, ...(binary ? { raw: true } : {}), ...(key ? { key } : {}) })
    if (!said) return false
    await this.paced()
    return true
  }
  wake(): void {
    this.link?.say({ t: 'wake' })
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
    this.told?.({ refused: refusalWords('signed-out') ?? '' })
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

import { SvelteMap } from 'svelte/reactivity'
import { afterQuiet, log, oneAtATime, retrying } from '../../platform/src/api'
import type { CacheChange, ChatCache, DraftRow } from './cache'
import { draftKeyOf, isProse, joined, type Offer } from './shapes'

const ASIDE = '/aside/'
const isAside = ({ chat }: DraftRow) => chat.includes(ASIDE)
const keyOf = (row: string) => row.replace(/\/aside\/.*$/, '')
const byAge = (a: DraftRow, b: DraftRow) => a.at - b.at
export interface Leaving {
  row: () => CacheChange
  wrote: () => void
}
export class Drafts {
  private readonly texts = new SvelteMap<string, string>()
  private readonly unsaved = new Set<string>()
  private readonly handed = new Map<string, { under: number; rows: { words: string }[] }>()
  private readonly waiting = new Map<string, Offer>()
  private readonly offered = new Set<(offer: Offer) => void>()
  private readonly saveSoon = afterQuiet(() => this.save(), 600)
  private readonly saveAgain = afterQuiet(() => this.save(), 30_000, 30_000)
  private saving = Promise.resolve()
  private known = false
  private readonly run = `${ASIDE}${crypto.randomUUID()}`
  private readonly asides = new Set<string>()
  private readonly reading = retrying(() => void this.read())
  constructor(
    private cache: ChatCache | null,
    private readonly retired: (key: string) => boolean,
  ) {}
  readonly read = oneAtATime(async (): Promise<void> => {
    await this.saving
    const { cache } = this
    const kept = await cache?.drafts().catch((error: unknown) => {
      log('warn', `chats: the drafts could not be read: ${String(error)}`)
      return null
    })
    if (!cache || this.cache !== cache) return
    if (!kept) {
      if (!this.known) this.reading.again()
      return
    }
    this.reading.rest()
    const plain = kept.filter((one) => !isAside(one))
    if (this.known) this.renew(plain)
    else this.join(plain, kept.filter((one) => isAside(one) && !one.chat.endsWith(this.run)).sort(byAge))
    for (const { chat } of kept) if (this.retired(keyOf(chat))) this.keep(keyOf(chat), '')
  })
  private renew(kept: readonly DraftRow[]): void {
    const newer = (key: string) => this.unsaved.has(key) || this.handed.has(key)
    for (const key of [...this.texts.keys()]) if (!newer(key)) this.texts.delete(key)
    for (const { chat, text } of kept) if (!newer(chat)) this.texts.set(chat, text)
  }
  private join(plain: readonly DraftRow[], asides: readonly DraftRow[]): void {
    const typed = [...this.texts]
    this.known = true
    this.texts.clear()
    for (const { chat, text } of plain) this.texts.set(chat, text)
    const over = (one: DraftRow) => plain.some(({ chat, at }) => chat === keyOf(one.chat) && at > one.at)
    const joining = asides.filter((one) => isProse(one.chat) || !over(one))
    for (const [key, text] of [...joining.map((one) => [keyOf(one.chat), one.text] as const), ...typed])
      this.put(key, isProse(key) ? joined(this.of(key), text) : text)
    for (const { chat } of asides) this.asides.add(chat)
  }
  private rowOf(key: string): string {
    return this.known ? key : key + this.run
  }
  of(key: string, unwritten = ''): string {
    return this.texts.get(key) ?? unwritten
  }
  keep(key: string, text: string, unwritten = ''): void {
    const now = text === unwritten ? undefined : text
    if (this.texts.get(key) !== now) this.put(key, now)
  }
  private put(key: string, text: string | undefined): void {
    if (text === undefined) this.texts.delete(key)
    else this.texts.set(key, text)
    this.unsaved.add(key)
    this.saveSoon()
  }
  async hand(key: string, queued: (draft: Leaving) => Promise<void>): Promise<void> {
    const held = this.handed.get(key) ?? { under: 0, rows: [] }
    const row = { words: this.of(key) }
    this.handed.set(key, held)
    held.rows.push(row)
    held.under += 1
    this.texts.delete(key)
    try {
      await queued({
        row: () => this.row(key, row),
        wrote: () => (held.rows = held.rows.filter((one) => one !== row)),
      })
    } finally {
      held.under -= 1
      if (!held.under) {
        const whole = this.whole(key)
        this.handed.delete(key)
        this.put(key, whole)
      }
    }
  }
  private whole(key: string, sent?: { words: string }): string | undefined {
    const left = (this.handed.get(key)?.rows ?? []).filter((one) => one !== sent)
    const parts = [...left.map((one) => one.words), this.of(key)].filter(Boolean)
    return isProse(key) && parts.length ? parts.join('\n\n') : parts.at(-1)
  }
  offer(chat: string, text: string, more: { parent?: string; note?: string } = {}): void {
    const key = draftKeyOf(chat, more.parent)
    this.keep(key, joined(this.of(key), text))
    const offer: Offer = { chat, ...more }
    this.waiting.set(key, offer)
    for (const hear of this.offered) hear(offer)
  }
  offers(listener: (offer: Offer) => void): () => void {
    this.offered.add(listener)
    return () => this.offered.delete(listener)
  }
  take(chat: string, parent?: string): Offer | null {
    const key = draftKeyOf(chat, parent)
    const offer = this.waiting.get(key) ?? null
    this.waiting.delete(key)
    return offer
  }
  private row(key: string, sent?: { words: string }): CacheChange {
    const text = this.whole(key, sent)
    const chat = this.rowOf(key)
    if (!this.known) this.asides.add(chat)
    return text === undefined ? { t: 'undraft', chat } : { t: 'draft', draft: { chat, text, at: Date.now() } }
  }
  regained(chat: string, text: string, parent?: string): CacheChange {
    const key = draftKeyOf(chat, parent)
    this.keep(key, joined(this.of(key), text))
    return this.row(key)
  }
  letGo(): void {
    this.cache = null
    this.reading.rest()
    this.texts.clear()
    this.waiting.clear()
  }
  save(): Promise<void> {
    if (!this.cache || !this.unsaved.size) return this.saving
    const keys = [...this.unsaved]
    const merged = this.known ? [...this.asides] : []
    this.unsaved.clear()
    if (this.known) this.asides.clear()
    const changes = [
      ...keys.map((key) => this.row(key)),
      ...merged.map((chat): CacheChange => ({ t: 'undraft', chat })),
    ]
    const written = this.cache.write(changes).catch((error: unknown) => {
      for (const key of keys) this.unsaved.add(key)
      for (const row of merged) this.asides.add(row)
      this.saveAgain()
      log('warn', `chats: a draft could not be kept: ${String(error)}`)
    })
    this.saving = Promise.all([this.saving, written]).then(() => undefined)
    return this.saving
  }
}

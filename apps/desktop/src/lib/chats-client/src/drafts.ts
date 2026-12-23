import { SvelteMap } from 'svelte/reactivity'
import { afterQuiet, log } from '../../platform/src/api'
import type { CacheChange, ChatCache, DraftRow } from './cache'
import { draftKeyOf, isProse, joined, type Offer } from './shapes'

export class Drafts {
  private readonly texts = new SvelteMap<string, string>()
  private readonly unsaved = new Set<string>()
  private readonly handed = new Map<string, { under: number; rows: { words: string }[] }>()
  private readonly waiting = new Map<string, Offer>()
  private readonly offered = new Set<(offer: Offer) => void>()
  private readonly saveSoon = afterQuiet(() => this.save(), 600)
  private readonly saveAgain = afterQuiet(() => this.save(), 30_000, 30_000)
  private saving = Promise.resolve()
  constructor(private cache: ChatCache | null) {}
  read(kept: readonly DraftRow[]): void {
    const newer = (key: string) => this.unsaved.has(key) || this.handed.has(key)
    for (const key of [...this.texts.keys()]) if (!newer(key)) this.texts.delete(key)
    for (const { chat, text } of kept) if (!newer(chat)) this.texts.set(chat, text)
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
  async hand(key: string, queued: () => Promise<void>): Promise<void> {
    const held = this.handed.get(key) ?? { under: 0, rows: [] }
    const row = { words: this.of(key) }
    this.handed.set(key, held)
    held.rows.push(row)
    held.under += 1
    this.texts.delete(key)
    try {
      await queued()
      held.rows = held.rows.filter((one) => one !== row)
    } finally {
      held.under -= 1
      if (!held.under) {
        const whole = this.whole(key)
        this.handed.delete(key)
        this.put(key, whole)
      }
    }
  }
  private whole(key: string): string | undefined {
    const parts = [...(this.handed.get(key)?.rows ?? []).map((one) => one.words), this.of(key)].filter(Boolean)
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
  letGo(): void {
    this.cache = null
    this.texts.clear()
    this.waiting.clear()
  }
  save(): Promise<void> {
    if (!this.cache || !this.unsaved.size) return this.saving
    const at = Date.now()
    const keys = [...this.unsaved]
    this.unsaved.clear()
    const changes = keys.map((chat): CacheChange => {
      const text = this.whole(chat)
      return text === undefined ? { t: 'undraft', chat } : { t: 'draft', draft: { chat, text, at } }
    })
    const written = this.cache.write(changes).catch((error: unknown) => {
      for (const key of keys) this.unsaved.add(key)
      this.saveAgain()
      log('warn', `chats: a draft could not be kept: ${String(error)}`)
    })
    this.saving = Promise.all([this.saving, written]).then(() => undefined)
    return this.saving
  }
}

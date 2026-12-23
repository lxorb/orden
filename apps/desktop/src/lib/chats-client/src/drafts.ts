import { SvelteMap } from 'svelte/reactivity'
import { afterQuiet, log } from '../../platform/src/api'
import type { CacheChange, ChatCache, DraftRow } from './cache'
import { draftKeyOf, joined, type Offer, without } from './shapes'

export class Drafts {
  private readonly texts = new SvelteMap<string, string>()
  private readonly unsaved = new Set<string>()
  private readonly waiting = new Map<string, Offer>()
  private readonly offered = new Set<(offer: Offer) => void>()
  private readonly saveSoon = afterQuiet(() => void this.save(), 600)
  private readonly saveAgain = afterQuiet(() => void this.save(), 30_000, 30_000)
  private saving = Promise.resolve()
  constructor(private cache: ChatCache | null) {}
  read(kept: readonly DraftRow[]): void {
    for (const key of [...this.texts.keys()]) if (!this.unsaved.has(key)) this.texts.delete(key)
    for (const { chat, text } of kept) if (!this.unsaved.has(chat)) this.texts.set(chat, text)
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
    const words = this.of(key)
    await queued()
    this.put(key, without(words, this.of(key)) || undefined)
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
      const text = this.texts.get(chat)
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

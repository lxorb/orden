import { afterQuiet } from '../../platform/src/api'
import type { CacheChange, ChatCache, DraftRow } from './cache'
import { draftKeyOf, joined, type Offer } from './shapes'

export class Drafts {
  private readonly texts = new Map<string, string>()
  private readonly unsaved = new Set<string>()
  private readonly waiting = new Map<string, Offer>()
  private readonly offered = new Set<(offer: Offer) => void>()
  private readonly saveSoon = afterQuiet(() => void this.save(), 600, 3000)
  constructor(private readonly cache: () => ChatCache | null) {}
  of(key: string): string {
    return this.texts.get(key) ?? ''
  }
  keep(key: string, text: string): void {
    if (this.of(key) === text) return
    if (text) this.texts.set(key, text)
    else this.texts.delete(key)
    this.unsaved.add(key)
    this.saveSoon()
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
  read(kept: readonly DraftRow[]): void {
    for (const one of kept) if (!this.unsaved.has(one.chat)) this.texts.set(one.chat, one.text)
    void this.save()
  }
  async save(): Promise<void> {
    const cache = this.cache()
    if (!cache || !this.unsaved.size) return
    const at = Date.now()
    const changes = [...this.unsaved].map((chat): CacheChange => {
      const text = this.of(chat)
      return text ? { t: 'draft', draft: { chat, text, at } } : { t: 'undraft', chat }
    })
    this.unsaved.clear()
    await cache.write(changes).catch(() => undefined)
  }
  clear(): void {
    void this.save()
    this.unsaved.clear()
    this.waiting.clear()
    this.texts.clear()
  }
}

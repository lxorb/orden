import { SvelteMap } from 'svelte/reactivity'
import { account } from '../../accounts/src/api'
import { departuresOf } from '../../departures/src/api'
import { keptUntilGone, owed, oweTogether } from '../../held-database/src/api'
import { log, oneAtATime, retrying } from '../../platform/src/api'

const MOST = 100
const KIND = 'draft'
const rows = owed<{ key: string; text: string }>(KIND)
departuresOf('drafts', [keptUntilGone((kind) => kind === KIND)])
class Held {
  private readonly texts = new SvelteMap<string, string>()
  private readonly unsaved = new Set<string>()
  private looks = true
  private known = false
  private readonly later = retrying(() => void this.settle())
  constructor(private readonly who: string) {}
  of(key: string): string {
    return this.texts.get(key) ?? ''
  }
  keep(key: string, text: string): void {
    if (this.known && text === this.of(key)) return
    if (text) this.texts.set(key, text)
    else this.texts.delete(key)
    this.unsaved.add(key)
    void this.settle()
  }
  look(): void {
    this.looks = true
    void this.settle()
  }
  private readonly settle = oneAtATime(async () => {
    try {
      if (this.looks) await this.read()
      if (this.unsaved.size) await this.write()
      this.later.rest()
    } catch (error) {
      log('warn', `drafts: words are kept later: ${String(error)}`)
      this.later.again()
    }
  })
  private async read(): Promise<void> {
    const kept = (await rows.of(this.who)).map((one) => one.value)
    this.looks = false
    const held = new Map(kept.slice(-MOST).map(({ key, text }) => [key, text]))
    for (const key of this.texts.keys()) if (!held.has(key) && !this.unsaved.has(key)) this.texts.delete(key)
    for (const [key, text] of held) {
      if (!this.unsaved.has(key)) this.texts.set(key, text)
      else if (!this.known) this.texts.set(key, [text, this.of(key)].filter(Boolean).join('\n'))
    }
    for (const { key } of kept.slice(0, -MOST)) this.unsaved.add(key)
    this.known = true
  }
  private async write(): Promise<void> {
    const keys = [...this.unsaved]
    this.unsaved.clear()
    try {
      await oweTogether(
        keys.map((key) =>
          rows.owing(this.who, key, () => {
            const text = this.of(key)
            return text ? { key, text } : undefined
          }),
        ),
      )
    } catch (error) {
      for (const key of keys) this.unsaved.add(key)
      throw error
    }
  }
}
const accounts: Partial<Record<string, Held>> = {}
function mine(): Held {
  const who = account.who ?? 'nobody'
  return (accounts[who] ??= new Held(who))
}
export class Draft {
  private looked: Held | null = null
  constructor(private readonly key: string) {}
  private get held(): Held {
    const held = mine()
    if (this.looked !== held) held.look()
    this.looked = held
    return held
  }
  get value(): string {
    return this.held.of(this.key)
  }
  set value(text: string) {
    this.held.keep(this.key, text)
  }
}

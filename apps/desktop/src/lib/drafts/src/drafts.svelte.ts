import { SvelteMap } from 'svelte/reactivity'
import { account } from '../../accounts/src/api'
import { departuresOf } from '../../departures/src/api'
import { keptUntilGone, owed, oweTogether } from '../../held-database/src/api'
import { log, oneAtATime, retrying } from '../../platform/src/api'

const MOST = 100
const KIND = 'draft'
const rows = owed<{ key: string; text: string }>(KIND)
departuresOf('drafts', [keptUntilGone((kind) => kind === KIND)])
const texts = new SvelteMap<string, string>()
class Held {
  private readonly unsaved = new Set<string>()
  private looks = true
  private known = false
  private readonly later = retrying(() => void this.settle())
  private readonly mine: string
  constructor(private readonly who: string) {
    this.mine = `${who}\n`
  }
  of(key: string): string {
    return texts.get(this.mine + key) ?? ''
  }
  private put(key: string, text: string): void {
    if (text) texts.set(this.mine + key, text)
    else texts.delete(this.mine + key)
  }
  keep(key: string, text: string): void {
    if (this.known && text === this.of(key)) return
    this.put(key, text)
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
    for (const at of texts.keys()) {
      const key = at.slice(this.mine.length)
      if (at.startsWith(this.mine) && !held.has(key) && !this.unsaved.has(key)) texts.delete(at)
    }
    for (const [key, text] of held) {
      if (!this.unsaved.has(key)) this.put(key, text)
      else if (!this.known) this.put(key, [text, this.of(key)].filter(Boolean).join('\n'))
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
  private readonly held = mine()
  private looked = false
  constructor(private readonly key: string) {}
  get value(): string {
    if (!this.looked) this.held.look()
    this.looked = true
    return this.held.of(this.key)
  }
  set value(text: string) {
    this.held.keep(this.key, text)
  }
}

export const TEXTS = ['title', 'description'] as const
export type Text = (typeof TEXTS)[number]
export type Texts = Record<Text, string>
export type Came = 'kept' | 'refused' | 'unknown'
export type Copy = 'none' | 'gone' | 'there'
type Stand = 'typed' | 'copied' | 'either' | 'gone'
interface Dice {
  below: (most: number) => number
  pick: <T>(all: readonly T[]) => T
}
const wordsIn = (text: string): readonly string[] => text.match(/\bw\d+x\b/g) ?? []
const apart = (one: string, other: string) => wordsIn(one).filter((word) => !wordsIn(other).includes(word))

export class Words {
  private many = 0
  private readonly held = new Map<string, Map<string, Stand>>()
  private readonly again = new Set<string>()
  private readonly copies = new Set<string>()
  private readonly loose = new Set<string>()
  private of(id: string, key: Text): Map<string, Stand> {
    const held = this.held.get(`${id} ${key}`) ?? new Map<string, Stand>()
    this.held.set(`${id} ${key}`, held)
    return held
  }
  fresh(): string {
    return `w${String((this.many += 1))}x`
  }
  edited(dice: Dice, key: Text, text: string): string {
    const word = this.fresh()
    const there = wordsIn(text)
    const one = there.length ? dice.pick(there) : null
    const turn = dice.below(10)
    if (turn > 7) return key === 'title' ? `todo ${word}` : ''
    if (one && turn === 7) return text.replace(new RegExp(`\\s*\\b${one}\\b`), '').trim()
    if (one && turn === 6) return text.replace(one, word)
    if (one && turn === 5) return text.replace(one, `${word} ${one}`)
    if (one && turn === 4) return text.replace(one, `${one} ${word}`)
    if (key === 'description' && turn === 3) return `${word}\n${text}`.trim()
    return `${text}${key === 'title' || turn === 2 ? ' ' : '\n'}${word}`.trim()
  }
  back(id: string, key: Text, was: string, now: string, came: Came): void {
    this.wrote(id, key, was, now, came)
    if (came === 'refused') return
    for (const word of apart(now, was)) this.of(id, key).set(word, 'either')
  }
  wrote(id: string, key: Text, was: string, now: string, came: Came): void {
    const held = this.of(id, key)
    for (const word of apart(now, was))
      held.set(word, { kept: 'typed', refused: 'gone', unknown: 'either' }[came] as Stand)
    if (came === 'refused') return
    for (const word of apart(was, now))
      if (held.get(word) !== 'gone') held.set(word, came === 'kept' ? 'gone' : 'either')
  }
  copied(id: string, texts: Texts, was: Copy, kept: boolean): void {
    const first = !this.copies.has(id) && kept
    this.copies.add(id)
    for (const key of TEXTS) {
      const held = this.of(id, key)
      const now = wordsIn(texts[key])
      for (const [word, stand] of held)
        if (was === 'gone' || stand === 'copied' || (stand === 'gone' && now.includes(word))) held.set(word, 'either')
      for (const word of now) if (!held.has(word)) held.set(word, first ? 'copied' : 'either')
    }
  }
  unsure(text: string): void {
    for (const word of wordsIn(text)) this.loose.add(word)
  }
  sentAgain(id: string, key: Text): void {
    this.again.add(`${id} ${key}`)
  }
  wrong(id: string, texts: Texts): string[] {
    return TEXTS.flatMap((key) => {
      const held = this.of(id, key)
      const now = wordsIn(texts[key])
      const again = this.again.has(`${id} ${key}`)
      const said = (word: string): string | null => {
        const stand = held.get(word) ?? (this.loose.has(word) ? 'either' : undefined)
        const times = now.filter((one) => one === word).length
        if (!stand) return 'from nowhere'
        if (!times) return stand === 'typed' || stand === 'copied' ? `lost (${stand})` : null
        if (again) return null
        return stand === 'gone' ? 'back' : times > 1 ? 'twice' : null
      }
      return [...new Set([...held.keys(), ...now])].flatMap((word) => {
        const what = said(word)
        return what ? [`${id} has ${word} ${what} in the ${key} ${JSON.stringify(texts[key])}`] : []
      })
    })
  }
}

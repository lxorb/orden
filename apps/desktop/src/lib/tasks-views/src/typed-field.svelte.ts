import { oneAtATime } from '../../platform/src/api'

const newPart = () => `s${crypto.randomUUID().replace(/-/g, '').slice(0, 11)}`
export interface Said {
  readonly id: string
  readonly words: string
}
class Typing {
  words = $state('')
  readonly part = newPart()
  refused = false
  kept: string | null
  readonly keep = oneAtATime(() => this.write(this))
  constructor(
    readonly first: Said,
    private readonly write: (typing: Typing) => Promise<void>,
  ) {
    this.kept = first.words
  }
}
export class TypedField {
  private typing = $state.raw<Typing | null>(null)
  constructor(
    private readonly said: () => Said,
    private readonly write: (id: string, words: string, part: string) => Promise<string | null>,
    private readonly cleaned: (words: string) => string | null = (words) => words,
  ) {}
  get part(): string | null {
    return this.typing?.part ?? null
  }
  get value(): string {
    const { id, words } = this.said()
    return this.typing?.first.id === id ? this.typing.words : words
  }
  set value(words: string) {
    const said = this.said()
    const typing = this.typing?.first.id === said.id ? this.typing : new Typing(said, (one) => this.wrote(one))
    typing.words = words
    this.typing = typing
    void typing.keep()
  }
  private async wrote(typing: Typing): Promise<void> {
    const words = this.cleaned(typing.words)
    if (words === null || words === typing.kept) return
    typing.refused = (await this.write(typing.first.id, words, typing.part)) !== null
    if (!typing.refused) typing.kept = words
  }
  async done(): Promise<void> {
    const { typing } = this
    if (!typing || typing.refused) return this.leave()
    this.typing = null
    await typing.keep()
    if (typing.refused) this.typing ??= typing
  }
  async leave(): Promise<void> {
    const { typing } = this
    if (!typing) return
    const { id, words } = this.said()
    const { first, kept } = typing
    const mine = id === first.id
    typing.words = this.cleaned(typing.words) ?? (mine && kept === first.words ? words : first.words)
    if (mine && words !== typing.words && typing.words !== first.words) typing.kept = null
    const landed = typing.keep()
    if (typing.words !== typing.kept) await landed
    if (this.typing === typing && !typing.refused) this.typing = null
  }
}

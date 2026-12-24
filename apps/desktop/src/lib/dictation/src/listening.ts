import { quietly } from '../../platform/src/api'
import { unawaited } from '@orden/contracts'
import { takeSound } from './recorder/sound'
import type { Take } from './recorder/take'
import { heardPiece } from './recorder/transcribe'
import { RATE, wavOf } from './recorder/wav'
import type { Taken } from './engines.svelte'
import { cleaned, promptOf } from './heard'
import { local } from './local.svelte'
import { Ear, FRAME, meter } from './speech'
import { type Field, Spot } from './spot'

export type Road = Exclude<Taken, 'device'>
const LIVE_EVERY: Record<Road, number> = { local: 300, provider: 1_200, account: 2_500 }
const NEW_SPEECH = 8
const PIECE = 2_000
export interface Hooks {
  level: (level: number) => void
  over: () => void
  ended: (trouble?: string) => void
}
export interface Place {
  readonly field: Field
  readonly engine: Taken
  readonly words: readonly string[]
}
export interface Listening {
  finish: (again?: Place) => Promise<void>
  cancel: () => void
  leave: () => boolean
  part: () => void
  release: () => void
}
type Hears = (sound: Float32Array, prompt: string, final: boolean) => Promise<string>
export async function listen(field: Field, road: Road, words: readonly string[], hooks: Hooks): Promise<Listening> {
  const session = new Session(field, words, await hearsOn(road, words), LIVE_EVERY[road], hooks)
  await session.open()
  return session
}
async function hearsOn(road: Road, words: readonly string[]): Promise<Hears> {
  if (road === 'local') return hearsHere(words)
  return async (sound, prompt, final) => (await heardPiece(wavOf(sound), { prompt, road, tries: final ? 3 : 1 })).text
}
export async function hearsHere(words: readonly string[]): Promise<Hears> {
  if (!local.ready) {
    unawaited(local.fetch())
    throw new Error('The speech model is still downloading.')
  }
  await local.open()
  const { invoke } = await import('../../crate/src/api')
  const names = new TextEncoder().encode(words.join('\n'))
  return (sound, _prompt, final) => {
    const said = final ? names : new Uint8Array()
    const body = new Uint8Array(4 + said.length + sound.byteLength)
    new DataView(body.buffer).setUint32(0, said.length, true)
    body.set(said, 4)
    body.set(new Uint8Array(sound.buffer, sound.byteOffset, sound.byteLength), 4 + said.length)
    return invoke('dictation_local_hear', body)
  }
}
const joinedWords = (all: readonly string[]) => all.filter(Boolean).join(' ')
export class Session implements Listening {
  private readonly ear = new Ear()
  private sound: Float32Array = new Float32Array()
  private take: Take | null = null
  private over = false
  private spot: Spot | null = null
  private writing: object | null = null
  private live: 'ready' | 'asking' | 'off' = 'ready'
  private shown: { from: number; to: number; said: string }[] = []
  private from = 0
  private shownTo = 0
  private owedFrom = 0
  private askedTo = 0
  private askedAt = -Infinity
  private level = 0
  constructor(
    private field: Field,
    private words: readonly string[],
    private hears: Hears,
    private readonly every: number,
    private readonly hooks: Hooks,
    private readonly opens: typeof takeSound = takeSound,
  ) {
    this.place()
  }
  private place(): Spot {
    return (this.spot ??= new Spot(this.field, () => this.typedInto()))
  }
  private letGo(): void {
    this.spot?.release()
    this.spot = null
  }
  async open(): Promise<void> {
    try {
      this.take = await this.opens((sound) => this.heard(sound), this.hooks.over)
    } catch (error) {
      this.letGo()
      throw error
    }
  }
  private heard(sound: Float32Array): void {
    if (this.over) return
    this.sound = sound
    this.ear.hear(sound)
    const level = meter(this.ear.levels.slice(-4).reduce((high, one) => Math.max(high, one), 0))
    this.level = level > this.level ? level : this.level * 0.6 + level * 0.4
    this.hooks.level(this.level)
    void this.hearLive()
  }
  private stretch(): { to: number; ends: boolean } | null {
    if (this.over || this.live !== 'ready') return null
    const now = this.ear.levels.length
    const end = this.ear.endOf(this.from, now)
    if (end !== null) return { to: end, ends: true }
    const due = performance.now() - this.askedAt >= this.every
    return due && this.ear.spokenIn(this.askedTo, now) >= NEW_SPEECH ? { to: now, ends: false } : null
  }
  private async hearLive(): Promise<void> {
    const stretch = this.stretch()
    if (!stretch) return
    const { to, ends } = stretch
    this.live = 'asking'
    this.askedAt = performance.now()
    this.askedTo = to
    try {
      const { from } = this
      const heard = await this.hear(from, to, this.shownIn(0, from), false)
      if (this.over) return
      const said = heard || this.shownIn(from, to)
      this.shown = [...this.shown.filter((one) => one.from < from), { from, to, said }]
      this.place().show(this.shownIn(0, to), true)
      this.shownTo = to
      if (ends) this.from = to
      this.live = 'ready'
    } catch (error: unknown) {
      quietly(error)
      this.live = 'off'
    }
    return this.hearLive()
  }
  private shownIn(from: number, to: number): string {
    const within = this.shown.filter((one) => one.to > from && one.from < to)
    return joinedWords(within.map((one) => one.said))
  }
  private async hear(from: number, to: number, said: string, final: boolean): Promise<string> {
    const span = this.ear.trimmed(from, to)
    if (!span || !this.ear.saysAnything(span.from, span.to)) return ''
    const prompt = promptOf(`${this.place().before()} ${said}`, this.words)
    const heard = await this.hears(this.sound.slice(span.from * FRAME, span.to * FRAME), prompt, final)
    return cleaned(heard, prompt, (this.ear.spokenIn(span.from, span.to) * FRAME) / RATE)
  }
  async finish(again?: Place): Promise<void> {
    const run = (this.writing = {})
    this.stop()
    if (again && again.field !== this.field) {
      this.spot?.restore()
      this.letGo()
      this.field = again.field
    }
    const shown = this.shownIn(0, Infinity)
    if (!this.spot && shown) this.place().show(shown, false)
    if (again && again.engine !== 'device') {
      const hears = await hearsOn(again.engine, again.words)
      if (this.writing !== run) return
      this.hears = hears
      this.words = again.words
    }
    try {
      const span = this.ear.trimmed(this.owedFrom, this.ear.levels.length)
      let said = ''
      for (const { from, to } of span ? this.ear.piecesOf(span.from, span.to, PIECE) : []) {
        const words = await this.hear(from, to, said, true)
        if (this.writing !== run) return
        said = joinedWords([said, words || this.shownIn(from, to)])
      }
      this.place().show(said, false)
      this.letGo()
      if (this.take) unawaited(this.take.drop())
    } catch (error) {
      if (this.writing !== run) return
      this.spot?.plain()
      throw error
    }
  }
  cancel(): void {
    this.spot?.restore()
    this.release()
  }
  leave(): boolean {
    this.spot?.restore()
    this.end()
    const owes = this.ear.saysAnything(this.owedFrom, this.ear.levels.length)
    if (!owes) void this.take?.drop()
    return owes
  }
  part(): void {
    this.end()
    const { take } = this
    void take
      ?.stop()
      .catch(quietly)
      .finally(() => take.letGo())
  }
  release(): void {
    this.end()
    void this.take?.drop()
  }
  private end(): void {
    this.writing = null
    this.stop()
    this.letGo()
  }
  private stop(): void {
    this.over = true
    void this.take?.microphone.stop()
    this.hooks.level(0)
  }
  private typedInto(): void {
    this.shown = []
    if (this.over) {
      this.letGo()
      return
    }
    this.owedFrom = this.shownTo
    this.stop()
    this.letGo()
    this.hooks.ended()
  }
}

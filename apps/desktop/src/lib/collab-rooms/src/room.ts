import type { SharedDoc } from '@orden/editor'
import type { Settling } from './apart'
import { bind, replace } from './bind'
import { HERE } from './door'
import { type Base, meeting } from './join'
import { type Entering, WordsRoom } from './joined'

export interface Joining extends Entering {
  note: SharedDoc
  hash: string | null
  digest: (text: string) => Promise<string>
  apart: (theirs: string) => Promise<Settling>
  holds: () => boolean
}
const REMEMBERED = 60_000
const shared = new Map<string, { words: string; at: number }>()
function sharedBefore(noteId: string): string | null {
  const kept = shared.get(noteId)
  shared.delete(noteId)
  return kept && Date.now() - kept.at < REMEMBERED ? kept.words : null
}
async function writtenAs(words: string, hash: string, digest: (text: string) => Promise<string>): Promise<boolean> {
  if ((await digest(words)) === hash) return true
  return words.includes('\n') && (await digest(words.replace(/\r?\n/g, '\r\n'))) === hash
}
export class Room extends WordsRoom {
  private unbind: (() => void) | null = null
  private awaiting = false
  private met: Promise<void> | null = null
  protected readonly note: SharedDoc
  constructor(private readonly joining: Joining) {
    super(joining)
    this.note = joining.note
  }
  override get settled(): boolean {
    return super.settled && this.bound
  }
  get bound(): boolean {
    return this.unbind !== null
  }
  get waiting(): boolean {
    return this.awaiting
  }
  override leave() {
    this.unbind?.()
    this.unbind = null
    super.leave()
  }
  protected override shows(): boolean {
    return this.bound && super.shows()
  }
  protected override together(): Promise<void> {
    return (this.met ??= this.meet())
  }
  private async meet() {
    const base = await this.startedFrom()
    if (base === undefined) return
    if (await this.settleAgainst(base)) {
      this.unbind = bind(this.note, this.text, () => this.holds())
      this.showPresent()
    }
  }
  private async startedFrom(): Promise<Base | null | undefined> {
    const { hash, digest } = this.joining
    const before = sharedBefore(this.joining.noteId)
    if (!this.holds()) return undefined
    if (hash === null) return null
    const asked = this.note.text.toString()
    const asksRoom = this.words
    const [mine, theirs] = await Promise.all([writtenAs(asked, hash, digest), writtenAs(asksRoom, hash, digest)])
    if (!this.holds()) return undefined
    return {
      mine: (mine || asked === before) && this.note.text.toString() === asked,
      theirs: (theirs || asksRoom === before) && this.words === asksRoom,
    }
  }
  protected override rebuilt() {
    if (this.unbind) shared.set(this.joining.noteId, { words: this.words, at: Date.now() })
  }
  private async settleAgainst(base: Base | null): Promise<boolean> {
    const met = meeting(this.note.text.toString(), this.words, base)
    if (met.kind === 'take') this.note.arrived([met.change])
    if (met.kind === 'offer') this.door.doc.transact(() => replace(this.text, met.change), HERE)
    if (met.kind !== 'apart') return true
    const answer = await this.joining.apart(this.words)
    if (!this.holds()) return false
    if (answer === 'wait') {
      this.awaiting = true
      return false
    }
    return await this.settleAgainst(answer === 'take' ? { mine: true, theirs: false } : { mine: false, theirs: true })
  }
}

export type PenAsk = 'erase' | 'lasso' | 'hand'
export interface Contact {
  pen: boolean
  asks: PenAsk | null
}
const ERASER_BIT = 32
const RIGHT_BIT = 2
export interface Reported {
  pointerType: string
  button: number
  buttons: number
}
export interface Felt {
  pressure: number
  tiltX: number
  tiltY: number
  altitudeAngle?: number
  azimuthAngle?: number
}
export function hovering(event: { buttons: number }): boolean {
  return event.buttons === 0
}
export interface Glass {
  penSeen: boolean
  touch: boolean
  button: PenAsk | null
  sideErases: () => boolean
}
export function penKind(event: Reported, glass: Glass): { kind: 'mouse' | 'pen' | 'touch'; asks: PenAsk | null } {
  const erases = (event.buttons & ERASER_BIT) !== 0 || event.button === 5
  const held = erases || (event.buttons & RIGHT_BIT) !== 0 || event.button === 2
  if (event.pointerType === 'pen') {
    if (erases && !glass.sideErases()) return { kind: 'pen', asks: 'erase' }
    return { kind: 'pen', asks: held ? glass.button : null }
  }
  if (event.pointerType === 'touch') return { kind: 'touch', asks: null }
  if (glass.penSeen && glass.touch && held) return { kind: 'pen', asks: glass.button }
  return { kind: 'mouse', asks: null }
}
export interface Turned {
  asks: PenAsk | null
  first: boolean
}
export class Contacts {
  private readonly held = new Map<number, Contact>()
  came(id: number, one: Contact) {
    if (one.pen) for (const [old, was] of this.held) if (was.pen) this.held.delete(old)
    this.held.set(id, one)
  }
  went(id: number) {
    this.held.delete(id)
  }
  has(id: number): boolean {
    return this.held.has(id)
  }
  get penned(): boolean {
    for (const one of this.held.values()) if (one.pen) return true
    return false
  }
  echo(event: Reported): boolean {
    return event.pointerType === 'mouse' && this.penned
  }
  turned(id: number, now: Contact): Turned | null {
    const was = this.held.get(id)
    if (!was || !now.pen) return null
    if (was.pen && (!now.asks || was.asks)) return null
    this.held.set(id, now)
    return { asks: now.asks, first: !was.pen }
  }
}
const PENCIL_GAIN = 0.8
const WATCHED = 24
export class Stylus {
  readonly gain: number
  flat = false
  private was: number | null = null
  private varied = false
  private seen = 0
  constructor({ userAgent, maxTouchPoints }: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>) {
    this.gain = maxTouchPoints > 0 && userAgent.includes('Mac OS X') ? PENCIL_GAIN : 1
  }
  saw(event: Reported & Felt) {
    if (event.pointerType !== 'pen' || this.varied || hovering(event)) return
    this.varied = this.was !== null && event.pressure !== this.was
    this.was = event.pressure
    this.seen += 1
    this.flat = !this.varied && this.seen >= WATCHED
  }
}

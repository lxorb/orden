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
export type PenShape = 'apple' | 'windows' | 'android' | 'chromeos' | 'desktop'
export type Lean = 'tilt' | 'spherical' | 'none'
type Force = 'reported' | 'flat'
export interface PenTraits {
  shape: PenShape
  gain: number
  coalesced: boolean
  predicted: boolean
  lean: Lean
  force: Force
}
export interface Said {
  agent: string
  touch: boolean
  coalesced: boolean
  predicted: boolean
}
const APPLE = /iPad|iPhone|iPod/
const MAC = /Macintosh|Mac OS X/
export function penShape(said: Said): PenShape {
  const agent = said.agent
  if (APPLE.test(agent)) return 'apple'
  if (MAC.test(agent)) return said.touch ? 'apple' : 'desktop'
  if (agent.includes('Windows NT')) return 'windows'
  if (agent.includes('CrOS')) return 'chromeos'
  if (agent.includes('Android')) return 'android'
  return said.touch ? 'android' : 'desktop'
}
const GAINS: Record<PenShape, number> = {
  apple: 0.8,
  windows: 1,
  android: 1,
  chromeos: 1,
  desktop: 1,
}
export function penProfile(said: Said): PenTraits {
  const shape = penShape(said)
  return {
    shape,
    gain: GAINS[shape],
    coalesced: said.coalesced,
    predicted: said.predicted,
    lean: 'none',
    force: 'reported',
  }
}
export function leanOf(event: Felt): Lean {
  if (event.tiltX !== 0 || event.tiltY !== 0) return 'tilt'
  const up = event.altitudeAngle
  if (typeof up === 'number' && up < Math.PI / 2) return 'spherical'
  return 'none'
}
const WATCHED = 24
export class Stylus {
  traits: PenTraits
  private was: number | null = null
  private varied = false
  private seen = 0
  constructor(said: Said) {
    this.traits = penProfile(said)
  }
  saw(event: Reported & Felt): boolean {
    if (event.pointerType !== 'pen') return false
    let changed = false
    const lean = leanOf(event)
    if (lean !== 'none' && lean !== this.traits.lean) {
      this.traits = { ...this.traits, lean }
      changed = true
    }
    if (this.varied || hovering(event)) return changed
    if (this.was !== null && event.pressure !== this.was) {
      this.varied = true
      if (this.traits.force !== 'reported') {
        this.traits = { ...this.traits, force: 'reported' }
        changed = true
      }
      return changed
    }
    this.was = event.pressure
    this.seen += 1
    if (this.seen >= WATCHED && this.traits.force !== 'flat') {
      this.traits = { ...this.traits, force: 'flat' }
      changed = true
    }
    return changed
  }
  get line(): string {
    const traits = this.traits
    return [
      traits.shape,
      `g${traits.gain}`,
      traits.lean,
      traits.force,
      traits.coalesced ? 'coalesced' : 'plain',
      traits.predicted ? 'predicted' : 'unguessed',
    ].join(' ')
  }
}

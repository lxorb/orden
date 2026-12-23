import { WITHIN } from '../../double-tap/src/api'
import type { Platform } from '../../ui-kit/src/api'
import { underAlt } from './letters'

const PLACES: readonly (readonly [string, number | 'last'])[] = [
  ...Array.from({ length: 8 }, (_, at) => [`app.note-${at + 1}.alt`, at] as const),
  ['app.note-ninth', 8],
  ['app.note-9.alt', 'last'],
]
export function numerals(count: number, keyFor: (id: string) => string | null, platform: Platform): (string | null)[] {
  const worn: (string | null)[] = Array.from({ length: count }, () => null)
  for (const [id, place] of PLACES) {
    const said = underAlt(keyFor(id), platform)
    const at = place === 'last' ? count - 1 : place
    if (said !== null && at >= 0 && at < count) worn[at] = said
  }
  return worn
}
export interface Stroke {
  key: string
  code: string
  altKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  metaKey: boolean
  repeat: boolean
  altGraph: boolean
}
function isDigit(stroke: Stroke): boolean {
  return /^Digit\d$/.test(stroke.code) || (/^\d$/.test(stroke.key) && !stroke.code.startsWith('Numpad'))
}
export class AltHold {
  private alt: 'up' | 'held' | 'spent' | 'second' = 'up'
  private tapped = Number.NEGATIVE_INFINITY
  private since = Number.NEGATIVE_INFINITY
  get holding(): boolean {
    return this.alt === 'held'
  }
  down(stroke: Stroke, now = Number.NaN, claimed = false): boolean {
    const alone = !stroke.ctrlKey && !stroke.shiftKey && !stroke.metaKey && !stroke.altGraph
    if (stroke.key === 'Alt') {
      if (stroke.repeat || this.alt !== 'up') return false
      this.since = now
      const second = now - this.tapped <= WITHIN
      this.alt = !alone ? 'spent' : second ? 'second' : 'held'
      return this.holding
    }
    this.tapped = Number.NEGATIVE_INFINITY
    if (!stroke.altKey) this.alt = 'up'
    else if (alone && (isDigit(stroke) || claimed)) this.alt = 'held'
    return this.holding
  }
  sense(alt: boolean, altGraph = false): boolean {
    const starts = alt && this.alt === 'up' && !altGraph
    if (!alt) this.alt = 'up'
    else if (starts) this.alt = 'held'
    return starts
  }
  released(now = Number.NaN): void {
    const tap = (this.alt === 'held' || this.alt === 'second') && now - this.since <= WITHIN
    this.tapped = tap ? now : Number.NEGATIVE_INFINITY
    this.alt = 'up'
  }
}

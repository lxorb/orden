import { answer, method } from './mobile-bridge'
import { asRecord, isNumber, parsed } from './stored'

export type Edges = Record<'top' | 'right' | 'bottom' | 'left', number>
const saidIn = (text: string) => asRecord(parsed(text))
const isSize = (value: unknown): value is number => isNumber(value) && value >= 0
export function edgesOf(text: string): Edges | null {
  const { top, right, bottom, left } = saidIn(text)
  return isSize(top) && isSize(right) && isSize(bottom) && isSize(left) ? { top, right, bottom, left } : null
}
function writeEdges(root: HTMLElement, edges: Edges): void {
  for (const [edge, size] of Object.entries(edges)) root.style.setProperty(`--inset-${edge}`, `${size}px`)
}
export interface Keys {
  keyboard: number
  height: number
}
export function keysOf(text: string): Keys {
  const { keyboard, height } = saidIn(text)
  return { keyboard: isSize(keyboard) ? keyboard : 0, height: isSize(height) ? height : 0 }
}
export function startInsets(keys?: (said: Keys) => void): void {
  const insets = method('insets')
  if (!insets) return
  const read = () => {
    const said = insets()
    const edges = edgesOf(said)
    if (edges) writeEdges(document.documentElement, edges)
    keys?.(keysOf(said))
  }
  read()
  answer('__ordenInsets', read)
}
export function tintSystemBars(dark: boolean): void {
  method('bars')?.(dark)
}

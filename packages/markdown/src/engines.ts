import { untilLoaded } from '@orden/contracts'
import { door } from './door'

type Maths = (typeof import('./maths'))['default']
type Emoji = typeof import('node-emoji')
let maths: Maths | null = null
let emoji: Emoji | null = null
const fetchMaths = door(async () => {
  useMaths((await import('./maths')).default)
})
const fetchEmoji = door(async () => {
  useEmoji(await import('node-emoji'))
})
const mathsThere = door(() => untilLoaded(fetchMaths))
const emojiThere = door(() => untilLoaded(fetchEmoji))
export const MOST_EMS = 100
const listeners = new Set<() => void>()
function landed() {
  for (const listen of [...listeners]) listen()
}
export const mathsEngine = (): Maths | null => maths
export const emojiTable = (): Emoji | null => emoji
export function useMaths(engine: Maths) {
  maths = engine
  landed()
}
export function useEmoji(table: Emoji) {
  emoji = table
  landed()
}
export const loadMaths = (): Promise<void> => (maths ? Promise.resolve() : mathsThere())
export const loadEmoji = (): Promise<void> => (emoji ? Promise.resolve() : emojiThere())
const hasMaths = (source: string): boolean => source.includes('$')
const SHORTCODE = /:[a-z0-9_+-]+:/i
const hasEmoji = (source: string): boolean => source.includes(':') && SHORTCODE.test(source)
export async function loadFor(source: string): Promise<void> {
  await Promise.all([!maths && hasMaths(source) && fetchMaths(), !emoji && hasEmoji(source) && fetchEmoji()])
}
export function onEngines(listen: () => void): () => void {
  listeners.add(listen)
  return () => listeners.delete(listen)
}

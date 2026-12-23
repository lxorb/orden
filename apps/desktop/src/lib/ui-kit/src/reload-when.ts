import { overlays } from './overlays'
import { keep, storedText, isNative, reload, whenQuiet } from '../../platform/src/api'

const HANDS_OFF = 3000
const RELOADED_FOR = 'orden:reloaded-for'
const RELOADED = 'reloaded'
const HANDS = ['keydown', 'pointerdown', 'pointerup', 'pointercancel', 'pointermove', 'wheel']
interface Missing {
  held: () => boolean
  settled: () => Promise<boolean>
  due: () => void
  offer: () => void
}
export function entryOf(markup: string): string | null {
  for (const [tag] of markup.matchAll(/<script\b[^>]*>/gi)) {
    if (!/\btype\s*=\s*["']?module\b/i.test(tag)) continue
    const source = /\bsrc\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1]
    if (source) return source
  }
  return null
}
export function verdict(running: string | null, served: string, reloadedFor: string | null): 'reload' | 'offer' {
  return served !== running && served !== reloadedFor ? 'reload' : 'offer'
}
export async function answer(page: Missing): Promise<boolean> {
  const served = isNative ? entryRunning() : await entryServed()
  if (served === null) return false
  const demo = Boolean(document.documentElement.dataset.demo)
  const went = demo ? new URLSearchParams(location.search).get(RELOADED) : storedText(RELOADED_FOR)
  if (verdict(entryRunning(), served, went) === 'offer') page.offer()
  else if (demo) {
    const again = new URL(location.href)
    again.searchParams.set(RELOADED, served)
    location.replace(again.href)
  } else {
    page.due()
    do {
      await handsOff(page)
    } while (!(await page.settled()))
    keep(RELOADED_FOR, served)
    await reload()
  }
  return true
}
function inField(): boolean {
  const field = document.activeElement
  if (!field || field.closest('.cm-editor')) return false
  return field.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
}
function handsOff(page: Missing): Promise<void> {
  return new Promise((done) => {
    const look = whenQuiet(() => {
      if (page.held() || overlays.depth > 0 || inField()) look()
      else {
        stop()
        done()
      }
    }, HANDS_OFF)
    const touched = () => look()
    const hidden = () => {
      if (document.hidden) look.flush()
    }
    const stop = () => {
      look.cancel()
      for (const hand of HANDS) removeEventListener(hand, touched, true)
      document.removeEventListener('visibilitychange', hidden)
    }
    for (const hand of HANDS) addEventListener(hand, touched, { capture: true, passive: true })
    document.addEventListener('visibilitychange', hidden)
    look()
    hidden()
  })
}
function entryRunning(): string | null {
  return document.querySelector('script[type="module"][src]')?.getAttribute('src') ?? null
}
async function entryServed(): Promise<string | null> {
  try {
    const page = await fetch('/', { cache: 'no-store', headers: { accept: 'text/html' } })
    return page.ok ? entryOf(await page.text()) : null
  } catch {
    return null
  }
}

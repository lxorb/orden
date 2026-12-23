import { sayNotice, type Scheme } from '@orden/contracts'
import { theme, type ThemeValue } from '../../../theme/src/api'
import { chooseFiles, PICTURES } from '../../../ui-controls/src/api'
import { fileBytes, forget, heardElsewhere, keepJson, afterQuiet, onceAFrame } from '../../../platform/src/api'
import { message } from '../../../ui-kit/src/api'
import { writing } from '../../../parting/src/api'
import { DARK_KEY, type Held, heldDark, heldWallpaper, WALLPAPER_KEY, WALLPAPER_THEME } from './held'
import { type Copy, forgetSource, keepSource, keptSource } from './kept'
import { sharpBelow, sharpSide } from './pixels'
import { copyOf, decode, type Drawable, made, sharp, type Tone, toneKey } from './render'
import { toneOf } from './settings'
import { showPicture } from './sheet'

type Slot = 'main' | 'dark'
const SLOTS = ['main', 'dark'] as const
const KEYS: Record<Slot, string> = { main: WALLPAPER_KEY, dark: DARK_KEY }
const COPIES: Record<Slot, Copy> = { main: 'source', dark: 'source-dark' }
const SAID: Record<Slot, Scheme> = { main: 'light', dark: 'dark' }
const MOVING = 1280
const LARGEST_COPY = 3200
function screenSide(): number {
  return Math.max(screen.width, screen.height, window.innerWidth, window.innerHeight)
}
function devicePixels(): number {
  return Math.min(LARGEST_COPY, Math.round(screenSide() * (window.devicePixelRatio || 1)))
}
function sharpLongest(blur: number, kept: boolean): number {
  const side = sharpSide(blur, screenSide(), devicePixels())
  return kept ? side : Math.min(MOVING, side)
}
const DIALS = ['blur', 'saturation'] as const
function dials(): Record<string, ThemeValue> {
  if (theme.id === WALLPAPER_THEME) return theme.values
  const kept: Record<string, ThemeValue> = {}
  for (const id of DIALS) {
    const value = theme.keptFor(WALLPAPER_THEME, id)
    if (value !== undefined) kept[id] = value
  }
  return kept
}
function blurDial(): number {
  return Number(dials().blur ?? 28)
}
function toneDial(): Tone {
  return toneOf(dials())
}
class Wallpaper {
  held = $state.raw<Record<Slot, Held | null>>({ main: heldWallpaper(), dark: heldDark() })
  private sources: Record<Slot, Drawable | null> = { main: null, dark: null }
  private turn: Promise<unknown> = Promise.resolve()
  private sharpAddress: string | null = null
  private readonly keepLater = afterQuiet(() => {
    if (theme.previewing) this.keepLater()
    else writing(this.inTurn(() => this.keepMade()))
  }, 400)
  private inTurn<T>(run: () => Promise<T>): Promise<T> {
    const mine = this.turn.then(run)
    this.turn = mine.catch(() => undefined)
    return mine
  }
  private async keepMade(): Promise<void> {
    await this.remake(true)
    for (const slot of SLOTS) this.write(slot)
    theme.rewear(WALLPAPER_THEME)
  }
  of(scheme: Scheme): Held | null {
    return scheme === 'dark' ? (this.held.dark ?? this.held.main) : this.held.main
  }
  owns(scheme: Scheme): boolean {
    return this.held[scheme === 'dark' ? 'dark' : 'main'] !== null
  }
  private wornBy(scheme: Scheme): Slot {
    return scheme === 'dark' && this.held.dark ? 'dark' : 'main'
  }
  take(picture: Blob, scheme: Scheme = 'light'): Promise<boolean> {
    const slot: Slot = scheme === 'dark' ? 'dark' : 'main'
    return this.inTurn(async () => {
      try {
        const copy = await copyOf(await decode(picture))
        const source = await decode(copy)
        await keepSource(copy, COPIES[slot])
        this.sources[slot] = source
        await this.make(slot, source, true, [0.5, 0.5])
        await this.wearSharp()
        this.write(slot)
        theme.rewear(WALLPAPER_THEME)
        if (theme.id !== WALLPAPER_THEME) theme.select(WALLPAPER_THEME)
        return true
      } catch (error) {
        sayNotice(message(error, 'That picture could not be read.'))
        return false
      }
    })
  }
  async choose(scheme: Scheme = 'light'): Promise<void> {
    const [file] = await chooseFiles({ accept: PICTURES })
    if (file) await this.take(file, scheme)
  }
  async takeFrom(path: string): Promise<void> {
    const bytes = await fileBytes(path).catch(() => new Uint8Array())
    await this.take(new Blob([bytes as BlobPart]))
  }
  clear(scheme: Scheme = 'light'): void {
    const slot: Slot = scheme === 'dark' ? 'dark' : 'main'
    void this.inTurn(async () => {
      this.sources[slot] = null
      this.held = { ...this.held, [slot]: null }
      forget(KEYS[slot])
      showPicture(SAID[slot], undefined)
      theme.rewear(WALLPAPER_THEME)
      await forgetSource(COPIES[slot])
      await this.wearSharp()
    })
  }
  place(scheme: Scheme, x: number, y: number, kept: boolean): void {
    const slot = this.wornBy(scheme)
    const held = this.held[slot]
    if (!held) return
    const focus: [number, number] = [clamp(x), clamp(y)]
    const next = { ...held, focus }
    this.held = { ...this.held, [slot]: next }
    showPicture(SAID[slot], next)
    theme.rewear(WALLPAPER_THEME, false)
    if (kept) {
      this.write(slot)
      theme.rewear(WALLPAPER_THEME)
    }
  }
  async wake(): Promise<void> {
    const stale = SLOTS.some((slot) => {
      const held = this.held[slot]
      return held !== null && (held.span === undefined || held.tone !== toneKey(toneDial()))
    })
    await this.inTurn(() => (stale ? this.keepMade() : this.wearSharp()))
  }
  async redial(): Promise<void> {
    await this.inTurn(() => this.remake(false))
    theme.rewear(WALLPAPER_THEME, false)
    this.keepLater()
  }
  resheet(): void {
    theme.rewear(WALLPAPER_THEME, false)
    this.keepLater()
  }
  private async remake(kept: boolean): Promise<void> {
    const blur = blurDial()
    const tone = toneKey(toneDial())
    for (const slot of SLOTS) {
      const held = this.held[slot]
      if (!held) continue
      const sharpened = blur < sharpBelow(screenSide())
      const current = held.blur === blur && held.tone === tone && held.span !== undefined
      if (current && !(kept && sharpened)) continue
      const source = await this.sourceOf(slot)
      if (source) await this.make(slot, source, kept)
    }
    await this.wearSharp(kept)
  }
  private async sourceOf(slot: Slot): Promise<Drawable | null> {
    const held = this.sources[slot]
    if (held) return held
    const kept = await keptSource(COPIES[slot])
    const source = kept ? await decode(kept).catch(() => null) : null
    if (source) this.sources[slot] = source
    return source
  }
  private async make(slot: Slot, source: Drawable, kept: boolean, centred?: [number, number]): Promise<void> {
    const blur = blurDial()
    const tone = toneDial()
    const side = screenSide()
    const least = sharpBelow(side)
    const soft = made(source, Math.max(blur, least), tone, side)
    const copy = blur < least ? await sharp(source, blur, tone, side, sharpLongest(blur, kept)) : null
    const focus = centred ?? this.held[slot]?.focus
    if (this.sources[slot] !== source || !focus) return
    const held = { ...soft, blur, ...(copy ? { span: copy.span, mean: copy.mean } : {}), focus }
    this.sharpened[slot] = copy?.picture ?? null
    this.held = { ...this.held, [slot]: held }
    showPicture(SAID[slot], held)
  }
  private sharpened: Record<Slot, Blob | null> = { main: null, dark: null }
  private async wearSharp(kept = true): Promise<void> {
    const slot = this.wornBy(theme.current)
    const held = this.held[slot]
    let copy = this.sharpened[slot]
    if (held && held.blur < sharpBelow(screenSide()) && copy === null) {
      const source = await this.sourceOf(slot)
      if (source) {
        const made = await sharp(source, held.blur, toneDial(), screenSide(), sharpLongest(held.blur, kept))
        copy = made.picture
        this.sharpened[slot] = copy
      }
    }
    const wanted = held && held.blur < sharpBelow(screenSide()) ? copy : null
    const root = document.documentElement.style
    if (this.sharpAddress) URL.revokeObjectURL(this.sharpAddress)
    this.sharpAddress = wanted ? URL.createObjectURL(wanted) : null
    if (this.sharpAddress) root.setProperty('--wallpaper-sharp', `url("${this.sharpAddress}")`)
    else root.removeProperty('--wallpaper-sharp')
  }
  sleep(): void {
    if (this.sharpAddress) URL.revokeObjectURL(this.sharpAddress)
    this.sharpAddress = null
    document.documentElement.style.removeProperty('--wallpaper-sharp')
  }
  rescheme(): void {
    void this.inTurn(() => this.wearSharp())
  }
  heard(slot: Slot): void {
    this.held = { ...this.held, [slot]: slot === 'dark' ? heldDark() : heldWallpaper() }
    this.sources[slot] = null
    this.sharpened[slot] = null
    theme.rewear(WALLPAPER_THEME)
    if (theme.id === WALLPAPER_THEME) this.rescheme()
  }
  private write(slot: Slot): void {
    const held = this.held[slot]
    if (!held) return
    if (keepJson(KEYS[slot], held)) showPicture(SAID[slot], undefined)
  }
}
function clamp(value: number): number {
  return Math.min(1, Math.max(0, value))
}
export const wallpaper = new Wallpaper()
heardElsewhere(
  SLOTS.map((one) => KEYS[one]),
  (key) => {
    for (const slot of SLOTS) if (key === null || KEYS[slot] === key) wallpaper.heard(slot)
  },
)
$effect.root(() => {
  let making = false
  let again = false
  const next = () => {
    if (making) {
      again = true
      return
    }
    making = true
    void wallpaper.redial().finally(() => {
      making = false
      if (!again) return
      again = false
      requestAnimationFrame(next)
    })
  }
  const sheet = onceAFrame(() => wallpaper.resheet())
  const following = () => theme.id === WALLPAPER_THEME && theme.settings.some((one) => one.id === 'blur')
  const changed = () => {
    let last: string | null = null
    return (now: string) => {
      const was = last
      last = now
      return was !== null && was !== now
    }
  }
  const baked = changed()
  const said = changed()
  const side = changed()
  let slept = false
  $effect(() => {
    if (!following()) return
    if (baked(`${blurDial()} ${toneKey(toneDial())}`)) next()
  })
  $effect(() => {
    if (!following()) return
    const { grain, empty, ground } = theme.values
    if (said(JSON.stringify([grain, empty, ground, theme.accent]))) sheet()
  })
  $effect(() => {
    if (theme.id !== WALLPAPER_THEME) {
      slept = true
      wallpaper.sleep()
      return
    }
    const turned = side(theme.current)
    if (turned || slept) wallpaper.rescheme()
    slept = false
  })
})

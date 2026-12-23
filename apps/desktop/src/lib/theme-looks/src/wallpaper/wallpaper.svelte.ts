import { sayNotice, type Scheme, unawaited } from '@orden/contracts'
import { theme, type ThemeValue } from '../../../theme/src/api'
import { chooseFiles, PICTURES } from '../../../ui-controls/src/api'
import { fileBytes, forget, heardElsewhere, inTurn, amend, afterQuiet, onceAFrame } from '../../../platform/src/api'
import { message } from '../../../ui-kit/src/api'
import { writing } from '../../../parting/src/api'
import { DARK_KEY, type Held, heldDark, heldWallpaper, WALLPAPER_KEY, WALLPAPER_THEME } from './held'
import { forgetOthers, forgetSource, keepSource, keptSource } from './kept'
import { sharpBelow, sharpSide } from './pixels'
import { copyOf, decode, type Drawable, made, sharp, type Tone, toneKey } from './render'
import { toneOf } from './settings'
import { showPicture } from './sheet'

type Slot = 'main' | 'dark'
const SLOTS = ['main', 'dark'] as const
const KEYS: Record<Slot, string> = { main: WALLPAPER_KEY, dark: DARK_KEY }
const STORED: Record<Slot, () => Held | null> = { main: heldWallpaper, dark: heldDark }
const UNNAMED: Record<Slot, string> = { main: 'source', dark: 'source-dark' }
const nameOf = (slot: Slot, held: Held | null) => held && (held.source ?? UNNAMED[slot])
const UNKEPT = 'That file could not be kept.'
const ORIGINALS = () => 'orden:wallpaper-originals'
interface Named<T> {
  name: string
  picture: T
}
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
  private sources: Record<Slot, Named<Drawable> | null> = { main: null, dark: null }
  private turn: Promise<unknown> = Promise.resolve()
  private sharpAddress: string | null = null
  private readonly namedFirst = this.names()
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
    for (const slot of SLOTS) this.keepWorn(slot)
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
      const name = crypto.randomUUID()
      try {
        const copy = await copyOf(await decode(picture))
        const source = { name, picture: await decode(copy) }
        const { held, crisp } = await this.make(source, true)
        const keepAndName = async () => {
          await keepSource(copy, name).catch(() => {
            throw new Error(UNKEPT)
          })
          this.name(slot, { ...held, focus: [0.5, 0.5] })
        }
        await inTurn(ORIGINALS, (turn) => turn.write(keepAndName))
        this.sources[slot] = source
        this.sharpened[slot] = crisp
        await this.wearSharp()
        theme.rewear(WALLPAPER_THEME)
        if (theme.id !== WALLPAPER_THEME) theme.select(WALLPAPER_THEME)
        return true
      } catch (error) {
        if (this.named(slot) !== name) await forgetSource(name)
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
      const was = this.named(slot)
      forget(KEYS[slot])
      this.sources[slot] = null
      this.held = { ...this.held, [slot]: null }
      showPicture(SAID[slot], undefined)
      theme.rewear(WALLPAPER_THEME)
      if (was) await forgetSource(was)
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
      this.keepWorn(slot)
      theme.rewear(WALLPAPER_THEME)
    }
  }
  async wake(): Promise<void> {
    const stale = SLOTS.some((slot) => {
      const held = this.held[slot]
      return held !== null && (held.span === undefined || held.tone !== toneKey(toneDial()))
    })
    unawaited(inTurn(ORIGINALS, (turn) => turn.write(() => forgetOthers([...this.namedFirst, ...this.names()]))))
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
      if (!source) continue
      const { held: next, crisp } = await this.make(source, kept)
      const now = this.held[slot]
      if (!now || nameOf(slot, now) !== source.name) continue
      this.sharpened[slot] = crisp
      this.held = { ...this.held, [slot]: { ...next, focus: now.focus } }
      showPicture(SAID[slot], this.held[slot])
    }
    await this.wearSharp(kept)
  }
  private async sourceOf(slot: Slot): Promise<Named<Drawable> | null> {
    const name = nameOf(slot, this.held[slot])
    if (!name) return null
    const held = this.sources[slot]
    if (held?.name === name) return held
    const kept = await keptSource(name)
    const picture = kept ? await decode(kept).catch(() => null) : null
    return (this.sources[slot] = picture && { name, picture })
  }
  private async make({ name, picture }: Named<Drawable>, kept: boolean) {
    const blur = blurDial()
    const tone = toneDial()
    const side = screenSide()
    const least = sharpBelow(side)
    const soft = made(picture, Math.max(blur, least), tone, side)
    const copy = blur < least ? await sharp(picture, blur, tone, side, sharpLongest(blur, kept)) : null
    return {
      held: { ...soft, blur, ...(copy ? { span: copy.span, mean: copy.mean } : {}), source: name },
      crisp: copy && { name, picture: copy.picture },
    }
  }
  private sharpened: Record<Slot, Named<Blob> | null> = { main: null, dark: null }
  private async wearSharp(kept = true): Promise<void> {
    const slot = this.wornBy(theme.current)
    const held = this.held[slot]
    const made = this.sharpened[slot]
    let copy = made?.name === nameOf(slot, held) ? made.picture : undefined
    if (held && held.blur < sharpBelow(screenSide()) && !copy) {
      const source = await this.sourceOf(slot)
      if (source) {
        copy = (await sharp(source.picture, held.blur, toneDial(), screenSide(), sharpLongest(held.blur, kept))).picture
        this.sharpened[slot] = { name: source.name, picture: copy }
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
    this.sharpened[slot] = null
    theme.rewear(WALLPAPER_THEME)
    if (theme.id === WALLPAPER_THEME) this.rescheme()
  }
  private names(): (string | null)[] {
    return SLOTS.map((slot) => this.named(slot))
  }
  private named(slot: Slot): string | null {
    return nameOf(slot, STORED[slot]())
  }
  private name(slot: Slot, held: Held): void {
    if (!amend(KEYS[slot], () => held, { quiet: true })) throw new Error(UNKEPT)
    this.held = { ...this.held, [slot]: held }
    showPicture(SAID[slot], undefined)
  }
  private keepWorn(slot: Slot): void {
    const held = this.held[slot]
    if (!held || nameOf(slot, held) !== this.named(slot)) return
    if (amend(KEYS[slot], () => held)) showPicture(SAID[slot], undefined)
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

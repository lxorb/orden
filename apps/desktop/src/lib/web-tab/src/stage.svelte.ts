import { unawaited } from '@orden/contracts'
import { door } from '@orden/markdown/door'
import type { Gives } from '../../crate/src/api'
import { after, invoke, isDesktop } from '../../platform/src/api'
import {
  cardCorner,
  holds,
  type Layering,
  lateAfter,
  NOWHERE,
  type Place,
  placed,
  type PlaceEvent,
  type Placement,
  placementOf,
  type Rect,
  type Watch,
  watchOf,
} from './placing'

const still = door(() => import('./still'))
const SHOT_KEEPS = 400
export function sceneOf(page: Staged, pane: Rect | null = page.pane): string {
  return JSON.stringify([page.url, page.at, pane?.width, pane?.height, globalThis.devicePixelRatio])
}
let layering: Layering = 'hollows'
export function layered(said: Gives<'web_open'>): void {
  layering = said === true ? 'cut' : 'hollows'
}
export type Framing = 'card' | 'frame'
export class Latest {
  private flying: Promise<void> | null = null
  private next: Promise<void> | null = null
  constructor(private readonly send: () => Promise<void>) {}
  put(): Promise<void> {
    if (this.next) return this.next
    if (!this.flying) return this.fly()
    const after = () => {
      this.next = null
      return this.fly()
    }
    return (this.next = this.flying.then(after, after))
  }
  private fly(): Promise<void> {
    const flying = this.send().finally(() => {
      if (this.flying === flying) this.flying = null
    })
    this.flying = flying
    return flying
  }
}
export abstract class Staged {
  abstract url: string | null
  abstract at: string | null
  abstract readonly live: boolean
  abstract opening: Promise<void> | null
  place = $state.raw<Place>(NOWHERE)
  get sent(): Placement | null {
    return this.place.sent
  }
  get lent(): boolean {
    return this.place.lent
  }
  get onScreen(): boolean {
    return this.place.stand === 'in'
  }
  get wanted(): boolean {
    return this.place.stand !== 'out'
  }
  get shown(): boolean {
    const { light, veil, landed } = this.place
    return this.onScreen && light === 'lit' && landed?.visible === true && (!landed.away || veil !== 'no')
  }
  get coming(): boolean {
    return this.live && this.place.light !== 'opening' && !this.shown
  }
  framing = $state<Framing>('card')
  placing: Latest | null = null
  said = ''
  waits: number | null = null
  late: (() => void) | undefined
  shot = $state<string | null>(null)
  under = $state.raw<{ picture: string; scene: string } | null>(null)
  get grounded(): boolean {
    const pane = this.place.room?.pane ?? null
    return !!this.under && this.under.picture === this.shot && this.under.scene === sceneOf(this, pane)
  }
  shotAt = -Infinity
  shooting: Promise<void> | null = null
  watched: Watch = 'none'
  watching: Latest | null = null
  drawn = Promise.resolve()
  stirred = true
  pane: Rect | null = null
}
export abstract class Stage {
  abstract each(): [string, Staged][]
  abstract peek(tabId: string): Staged | undefined
  protected abstract drop(tabId: string): void
  protected abstract lostItsPlace(tabId: string): Promise<void>
  act(tabId: string, page: Staged, event: PlaceEvent): void {
    page.place = placed(page.place, event)
    const waits = page.live && this.peek(tabId) === page ? lateAfter(page.place) : null
    if (waits !== page.waits) {
      page.late?.()
      page.waits = waits
      page.late = waits === null ? undefined : after(() => this.act(tabId, page, { to: 'late' }), waits)
    }
    this.stage()
  }
  protected staged: Promise<{ page: Staged; settles: Promise<void> }[]> | null = null
  private stage(): void {
    if (!isDesktop) return
    this.staged ??= Promise.resolve().then(() => {
      this.staged = null
      return this.each().flatMap(([tabId, page]) => {
        if (!page.place.forgotten || holds(page.place, this.after(page)))
          return { page, settles: this.settle(tabId, page) }
        this.drop(tabId)
        return []
      })
    })
  }
  private after(page: Staged): Staged[] {
    const shown = this.each().map(([, one]) => one)
    return shown.slice(shown.indexOf(page) + 1)
  }
  protected async veiled(tabId: string, page: Staged, held = false): Promise<void> {
    await (await still()).stoodIn(this, tabId, page, held)
  }
  settle(tabId: string, page: Staged): Promise<void> {
    page.placing ??= new Latest(() => this.send(tabId, page))
    return page.placing.put()
  }
  private async send(tabId: string, page: Staged): Promise<void> {
    if (!page.live || page.opening || this.peek(tabId) !== page) return
    const { room } = page.place
    const one = placementOf(page, this.after(page), layering)
    if (!one || !room || (!one.visible && page.sent?.visible === false)) return
    const { pane, visible, takes, frame, cut } = one
    const args = { tab: tabId, pane, visible, takes, frame, cut, corner: one.corner ?? cardCorner() }
    const said = JSON.stringify([args, globalThis.devicePixelRatio])
    if (!page.sent || page.said !== said) {
      page.said = said
      this.act(tabId, page, { to: 'send', as: one })
      try {
        layered(await invoke('web_place', args))
      } catch {
        if (page.sent !== one || this.peek(tabId) !== page) return
        return this.lostItsPlace(tabId)
      }
      if (page.sent !== one) return
      this.act(tabId, page, { to: 'landed' })
    }
    if (page.shown) {
      if (page.pane?.width !== pane.width || page.pane.height !== pane.height) page.shot = null
      page.pane = room.pane
    }
    this.watch(tabId, page)
  }
  private watch(tabId: string, page: Staged): void {
    const watch = watchOf(page.place, this.still)
    if (watch === page.watched) return
    page.watched = watch
    if (watch !== 'sharp') page.under = null
    unawaited((page.watching ??= new Latest(() => this.follow(tabId, page))).put())
  }
  private async follow(tabId: string, { watched, place }: Staged): Promise<void> {
    const width = watched === 'sharp' ? null : (place.room?.pane.width ?? null)
    await invoke('web_watch_drawing', { tab: tabId, on: watched !== 'none', width }).catch(() => undefined)
  }
  still = $state(false)
  private inPlace(): [string, Staged][] {
    return this.each().filter(([, page]) => isDesktop && page.live && page.onScreen)
  }
  private hold(on: boolean): [string, Staged][] {
    this.still = on
    for (const [tabId, page] of this.each()) this.act(tabId, page, { to: 'still', on })
    return this.inPlace()
  }
  holdStill(): Promise<void> | null {
    const shown = this.hold(true)
    if (shown.length === 0) return null
    const held = shown.map(async ([tabId, page]) => {
      await this.veiled(tabId, page, true)
      unawaited(this.shoot(tabId, true))
    })
    return Promise.all(held).then(() => undefined)
  }
  clearWay(): void {
    for (const [tabId, page] of this.each()) this.act(tabId, page, { to: 'pictured' })
  }
  async letGo(): Promise<void> {
    await Promise.all(this.hold(false).map(([tabId, page]) => this.settle(tabId, page)))
  }
  async shoot(tabId: string, quick = false): Promise<void> {
    const page = this.peek(tabId)
    if (!isDesktop || !page?.live || !page.shown) return
    if (page.shot && performance.now() - page.shotAt < SHOT_KEEPS) return
    await this.retake(tabId, page, quick)
  }
  retake(tabId: string, page: Staged, quick = false): Promise<void> {
    page.shooting ??= this.photograph(tabId, page, quick).finally(() => (page.shooting = null))
    return page.shooting
  }
  private async photograph(tabId: string, page: Staged, quick: boolean): Promise<void> {
    const taken = { scene: sceneOf(page), at: performance.now() }
    const asked = invoke('web_shot', quick ? { tab: tabId, quick } : { tab: tabId })
    const picture = await asked.catch(() => null)
    if (picture) await (await still()).pictured(this, tabId, page, { ...taken, picture })
  }
  protected unpicture(tabId: string, page: Staged): void {
    page.shot = null
    void this.settle(tabId, page)
  }
  freshen(tabId: string): void {
    const page = this.peek(tabId)
    if (!page || (page.shot && performance.now() - page.shotAt < SHOT_KEEPS)) return
    this.unpicture(tabId, page)
    void this.shoot(tabId)
  }
}

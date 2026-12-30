import { webPages } from '@orden/contracts'
import { mount } from 'svelte'
import { overlays, pointerOn, viewport } from '../../ui-kit/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import type { Tab } from '../../documents/src/api'
import { boxOfPane } from '../../panes/src/api'
import { workspace } from '../../workspace/src/api'
import { type Anchor, type From, fromOf, REENTRY, siteOf, spot, whereOf } from './card'
import { runsTerminals } from './facts'
import TabCard from './TabCard.svelte'
import { stillOf } from './thumb'

interface Aim {
  tab: Tab
  box: Anchor
}
export interface Shown {
  tab: Tab
  title: string
  where: string
  from: From | null
  still: string | null
  x: number
  y: number
  sliding: boolean
}
interface Box {
  left: number
  top: number
  right: number
  bottom: number
}
const PREVIEW_MS = 500
const PASSING_MS = 100
const WIDE_REM = 16
const WORDS_TALL = 72
const STILL_TALL = 144
const FACTS_TALL = 48
class Hovering {
  card = $state.raw<Shown | null>(null)
  private aim: Aim | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private leftAt = Number.NEGATIVE_INFINITY
  private hushed: string | null = null
  private inside: string | null = null
  private tipped: Element | null = null
  private uncover: (() => void) | null = null
  constructor() {
    const hush = () => this.hush()
    window.addEventListener('pointerdown', hush, true)
    window.addEventListener('wheel', hush, { capture: true, passive: true })
    window.addEventListener('blur', hush)
    window.addEventListener(
      'keydown',
      (event) => {
        if (!WALKING.has(event.key) || !document.activeElement?.closest('[data-strip]')) this.hush()
      },
      true,
    )
    mount(TabCard, { target: document.body, props: { hovering: this } })
  }
  over(tab: Tab, node: Element, at: Element) {
    const comes = this.tipped !== null || this.inside !== tab.id
    this.inside = tab.id
    this.tipped = shortcuts.tipped(at, node)
    if (this.tipped) this.hideIn(PASSING_MS)
    else if (comes) this.restOn(tab, node)
  }
  out(tabId: string) {
    if (this.inside === tabId) this.inside = null
    this.leave(tabId)
  }
  restOn(tab: Tab, node: Element, focused = false) {
    const { left, right, bottom } = (node.closest('.tab')?.querySelector('.fill') ?? node).getBoundingClientRect()
    if (viewport.touch || tab.id === this.hushed) return
    const aim = { tab, box: { left, right, bottom } }
    this.aim = aim
    clearTimeout(this.timer)
    void this.stillFor(tab)
    const wait = this.card || performance.now() - this.leftAt < REENTRY ? 0 : PREVIEW_MS
    if (focused) void this.show(aim)
    else this.timer = setTimeout(() => (pointerOn(node) ? void this.show(aim) : this.out(tab.id)), wait)
  }
  leave(tabId: string) {
    if (this.hushed === tabId && this.inside !== tabId) this.hushed = null
    if (this.aim?.tab.id === tabId) this.hideIn(0)
  }
  private hideIn(wait: number) {
    this.aim = null
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      if (!this.aim) this.hide(true)
    }, wait)
  }
  hush() {
    if (!this.aim && !this.card) return
    this.hushed = (this.aim ?? this.card)?.tab.id ?? null
    this.aim = null
    clearTimeout(this.timer)
    this.hide(false)
  }
  private may(): boolean {
    if (this.tipped && pointerOn(this.tipped)) return false
    const own = this.uncover ? 1 : 0
    return overlays.depth <= own && workspace.panes.dragging === null && workspace.panes.landing === null
  }
  private async show(aim: Aim) {
    if (this.aim !== aim || !this.may()) return
    const { tab } = aim
    const web = tab.kind === 'web'
    const width = wide()
    const at = spot(aim.box, width, window.innerWidth)
    const still = await this.stillFor(tab)
    const facts = runsTerminals() ? FACTS_TALL : 0
    const tall = WORDS_TALL + (still ? STILL_TALL : 0) + facts
    const sliding = this.card !== null
    if (this.aim !== aim) return
    this.cover({ left: at.x, top: at.y, right: at.x + width, bottom: at.y + tall })
    this.card = {
      tab,
      title: tab.shown,
      where: web ? siteOf(webPages().addressOf(tab.id) ?? tab.address) : whereOf(tab.path, workspace.spaces),
      from: web ? fromOf(tab.path, tab.note.home, workspace.spaces, workspace.activeSpaceId) : null,
      still,
      x: at.x,
      y: at.y,
      sliding,
    }
    if (sliding && this.uncover) {
      this.uncover()
      this.uncover = overlays.peek('names', () => this.hush())
    }
  }
  private async stillFor(tab: Tab): Promise<string | null> {
    if (tab.kind !== 'web' || workspace.panes.at(tab.paneId)?.activeTabId === tab.id) return null
    const shot = webPages().of(tab.id).shot
    return shot ? stillOf(tab.id, shot, wide()) : null
  }
  private hide(left: boolean) {
    if (left && this.card) this.leftAt = performance.now()
    this.card = null
    this.uncover?.()
    this.uncover = null
  }
  private cover(box: Box): void {
    const over = workspace.panes.all.some((pane) => {
      const tab = workspace.tabs.find((one) => one.id === pane.activeTabId)
      if (tab?.kind !== 'web') return false
      const { live, shown } = webPages().of(tab.id)
      return live && shown && overlaps(pane.id, box)
    })
    if (over) this.uncover ??= overlays.peek('names', () => this.hush())
  }
}
const WALKING = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End'])
function wide(): number {
  return WIDE_REM * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16)
}
function overlaps(paneId: string, box: Box): boolean {
  const at = boxOfPane(paneId)?.getBoundingClientRect()
  return !!at && at.left < box.right && box.left < at.right && at.top < box.bottom && box.top < at.bottom
}
export const hovering = new Hovering()

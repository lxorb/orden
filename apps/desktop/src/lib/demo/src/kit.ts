import { overlays } from '../../ui-kit/src/api'
import { samePath } from '../../platform/src/api'
import { paletteWords, type Tab, workspace } from '../../workspace/src/api'
import { type Move, walker } from './motion'
import { boxOf, type Point, type Pointer } from './pointer'

export interface LoopScene {
  period: number
  ready: () => Promise<void>
  tick: (ms: number, now: number) => void
}
export const scheme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')
export const phone = () => document.documentElement.dataset.demo === 'phone'
export const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))
export const frame = () => new Promise((done) => requestAnimationFrame(done))
export const until = async <T>(found: () => T | null | undefined): Promise<T> => {
  for (;;) {
    const one = found()
    if (one) return one
    await pause(30)
  }
}
export const tabAt = (path: string): Promise<Tab> => until(() => workspace.tabs.find((one) => samePath(one.path, path)))
export async function opened(path: string): Promise<Tab> {
  await workspace.open(path)
  return tabAt(path)
}
export function front(tab: Tab | null | undefined) {
  if (tab && workspace.activeTabId !== tab.id) workspace.activate(tab.id)
}
export const rest = (): Point => ({ x: innerWidth * 0.74, y: innerHeight * 0.8 })
export const box = (selector: string) => () => boxOf(selector)
export const picked = box('[role="option"][aria-selected="true"]')
export const search = box('button[aria-label="Search notes and commands"]:not([inert] *)')
export const tabs = box('button.overview[aria-label="Tabs"]')
export const tabButton = (tab: () => Tab | null) => () => boxOf(`button.pick[data-tab="${tab()?.id ?? ''}"]`)
export const nudged = (at: () => Point | null, dx: number, dy: number) => () => {
  const point = at()
  return point && { x: point.x + dx, y: point.y + dy }
}
export const checkbox = (words: string) => () => {
  const line = [...document.querySelectorAll('.cm-line')].find((one) => one.textContent.includes(words))
  const found = (line?.querySelector('input[type="checkbox"]') ?? line)?.getBoundingClientRect()
  return found ? { x: found.left + Math.min(found.width, 16) / 2, y: found.top + found.height / 2 } : null
}
export function stepper(go: (to: number) => Promise<void>) {
  let now = 0
  let wanted = 0
  let busy = false
  const run = async () => {
    busy = true
    try {
      while (now !== wanted) {
        const next = wanted
        await go(next)
        now = next
      }
    } finally {
      busy = false
    }
  }
  return (to: number) => {
    wanted = to
    if (!busy && now !== wanted) void run()
  }
}
export const stepOf = (ms: number, edges: readonly number[]) => edges.filter((one) => ms >= one).length
export function palette() {
  let said: string | null = null
  return (words: string | null) => {
    if (words === said) return
    said = words
    if (words === null) overlays.escape()
    else paletteWords.words = words
  }
}
export function walking(who: Pointer, moves: readonly Move[]) {
  const walk = walker(moves)
  return (ms: number) => {
    const { at, press } = walk(ms)
    who.show(at, press)
  }
}
export class Carried {
  private ghost: HTMLElement | null = null
  lift(source: HTMLElement | null, look: string) {
    if (this.ghost || !source) return
    const { width, height, left, top } = source.getBoundingClientRect()
    this.ghost = source.cloneNode(true) as HTMLElement
    this.ghost.style.cssText += `;position:fixed;left:0;top:0;width:${width}px;height:${height}px;margin:0;z-index:2147483646;pointer-events:none;transform:translate(${left}px, ${top}px);${look}`
    this.ghost.dataset.covers = ''
    document.body.append(this.ghost)
  }
  hold(at: Point | null, tilt: string, across?: number) {
    if (!this.ghost || !at) return
    const { width, height } = this.ghost.getBoundingClientRect()
    this.ghost.style.transform = `translate(${at.x - (across ?? width / 2)}px, ${at.y - height / 2}px) ${tilt}`
  }
  drop() {
    this.ghost?.remove()
    this.ghost = null
  }
}
export function fill(field: HTMLInputElement | null | undefined, value: string): void {
  if (!field || field.value === value) return
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

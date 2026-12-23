import { unawaited } from '@orden/contracts'
import { invoke } from '../../platform/src/api'
import { type Page, type pages as Pages, sceneOf } from './pages.svelte'
import type { Rect } from './placing'

type Held = typeof Pages
const GROUND_WAITS = 1000
const FRAME_WAITS = 500
const SLACK = 2
const SAMPLE = 16
const ARRIVAL_WAITS = 100
const overlaps = (one: Rect, other: Rect): boolean =>
  one.x < other.x + other.width &&
  other.x < one.x + one.width &&
  one.y < other.y + other.height &&
  other.y < one.y + one.height
export async function arrived(pages: Held, pane: Rect): Promise<void> {
  const into = [...pages.arriving].filter((one) => overlaps(one.pane, pane)).map((one) => one.done)
  if (into.length === 0) return
  await Promise.race([Promise.all(into), new Promise((go) => setTimeout(go, ARRIVAL_WAITS))])
}
export async function decoded(picture: string): Promise<HTMLImageElement | null> {
  if (typeof Image !== 'function') return null
  const one = new Image()
  one.src = picture
  try {
    await one.decode()
    return one
  } catch {
    return null
  }
}
function opaque(image: HTMLImageElement): boolean {
  const board = document.createElement('canvas')
  board.width = SAMPLE
  board.height = SAMPLE
  const pen = board.getContext('2d')
  if (!pen) return false
  pen.drawImage(image, 0, 0, SAMPLE, SAMPLE)
  const { data } = pen.getImageData(0, 0, SAMPLE, SAMPLE)
  for (let at = 3; at < data.length; at += 4) if (data[at] !== 255) return false
  return true
}
function fills(image: HTMLImageElement | null, picture: string, pane: Rect | null): boolean {
  if (!image || !pane || image.naturalWidth < 1) return false
  const tall = (image.naturalHeight * pane.width) / image.naturalWidth
  if (Math.abs(tall - pane.height) > SLACK) return false
  return picture.startsWith('data:image/jpeg') || opaque(image)
}
async function painted(): Promise<boolean> {
  if (typeof requestAnimationFrame !== 'function') return false
  const frames = new Promise<boolean>((go) => requestAnimationFrame(() => requestAnimationFrame(() => go(true))))
  return Promise.race([frames, new Promise<boolean>((go) => setTimeout(() => go(false), FRAME_WAITS))])
}
interface Taken {
  picture: string
  scene: string
  at: number
}
export async function pictured(pages: Held, tabId: string, page: Page, taken: Taken): Promise<void> {
  const { picture, scene, at } = taken
  const image = await decoded(picture)
  if ((!image && page.shot) || at < page.shotAt || scene !== sceneOf(page)) return
  const { grounded } = page
  const lies = page.watched === 'sharp' && fills(image, picture, page.pane)
  page.shot = picture
  page.shotAt = at
  const drawn = lies && (grounded || (await painted()))
  if (drawn && page.shot === picture && page.watched === 'sharp' && scene === sceneOf(page)) {
    page.under = { picture, scene }
  }
  unawaited(pages.settle(tabId, page))
}
async function calm(): Promise<void> {
  if (typeof document === 'undefined' || typeof document.getAnimations !== 'function') return
  const ending = () =>
    document
      .getAnimations()
      .filter((one) => one.playState === 'running' && one.effect?.getComputedTiming().endTime !== Infinity)
  for (let now = ending(); now.length > 0; now = ending()) {
    await Promise.allSettled(now.map((one) => one.finished))
  }
}
const newest = new WeakMap<Page, Taken>()
export async function drew(pages: Held, tabId: string, picture: string): Promise<void> {
  const page = pages.peek(tabId)
  if (!page || page.watched === 'none') return
  const waited = newest.has(page)
  newest.set(page, { picture, scene: sceneOf(page), at: Date.now() })
  if (waited) return
  await calm()
  const last = newest.get(page)
  newest.delete(page)
  const watched = pages.peek(tabId)?.watched ?? 'none'
  if (last && watched !== 'none') await pictured(pages, tabId, page, last)
}
export function glance(pages: Held, tabId: string): void {
  const page = pages.peek(tabId)
  if (!page?.live || !page.shown || page.watched !== 'none') return
  if (page.shot && !page.stirred) return
  page.stirred = false
  void pages.retake(tabId, page, true)
}
function hexOf(colour: string): string | null {
  const parts = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(colour)
  if (!parts) return null
  return `#${parts
    .slice(1, 4)
    .map((one) => Number(one).toString(16).padStart(2, '0'))
    .join('')}`
}
let ground: string | null = null
export function groundNow(): string | null {
  if (typeof document === 'undefined') return null
  try {
    const probe = document.createElement('i')
    probe.style.background = 'var(--bg)'
    document.body.append(probe)
    const said = hexOf(getComputedStyle(probe).backgroundColor)
    probe.remove()
    ground = said ?? ground
    return said
  } catch {
    return null
  }
}
export function watchGround(): void {
  if (typeof MutationObserver !== 'function' || typeof document === 'undefined') return
  let asked = false
  const looked = () => {
    asked = false
    const was = ground
    const now = groundNow()
    if (now && now !== was) void invoke('web_ground', { ground: now }).catch(() => undefined)
  }
  const watching = new MutationObserver(() => {
    if (asked) return
    asked = true
    if (typeof requestIdleCallback === 'function') requestIdleCallback(looked, { timeout: GROUND_WAITS })
    else setTimeout(looked, GROUND_WAITS)
  })
  for (const one of [document.documentElement, document.body]) watching.observe(one, { attributes: true })
}

import { invoke } from '../../platform/src/api'
import { type Page, type pages as Pages, type Rect, sceneOf } from './pages.svelte'

type Held = typeof Pages
const COVER_HIDES = 5000
const STILL_LOOKS = 100
const PICTURE_EVERY = 200
const GROUND_WAITS = 1000
const SHOT_WAITS = 300
const GROUND_RESTS = [0, 250, 500, 1000, 2000, 4000]
const LAY_WAITS = 2000
const LAY_LOOKS = 50
const FRAME_WAITS = 500
const SLACK = 2
const SAMPLE = 16
const ARRIVAL_WAITS = 100
const overlaps = (one: Rect, other: Rect): boolean =>
  one.x < other.x + other.width &&
  other.x < one.x + one.width &&
  one.y < other.y + other.height &&
  other.y < one.y + one.height
export async function letGo(pages: Held): Promise<void> {
  await Promise.all(
    pages.each().map(async ([tabId, page]) => {
      const at = page.heldAt
      if (!at) return
      await pages.put(tabId, page, at)
      if (!pages.still) page.heldAt = null
    }),
  )
}
export async function arrived(pages: Held, pane: Rect): Promise<void> {
  const into = [...pages.arriving].filter((one) => overlaps(one.pane, pane)).map((one) => one.done)
  if (into.length === 0) return
  await Promise.race([Promise.all(into), new Promise((go) => setTimeout(go, ARRIVAL_WAITS))])
}
function stirring(): boolean {
  if (typeof document === 'undefined' || typeof document.getAnimations !== 'function') return false
  return document.getAnimations().some((one) => one.playState === 'running')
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
function openToLayers(page: Page): boolean {
  const sent = page.sent
  return page.live && page.shown && !!sent?.visible && !sent.away && !sent.cut?.all
}
export async function lay(pages: Held, tabId: string): Promise<void> {
  const page = pages.peek(tabId)
  if (!page || page.grounding) return
  page.grounding = true
  try {
    for (const rest of GROUND_RESTS) {
      if (rest > 0) await new Promise<void>((go) => setTimeout(go, rest))
      if (page.grounded || pages.peek(tabId) !== page || !openToLayers(page)) return
      await layOnce(pages, tabId, page)
    }
  } finally {
    page.grounding = false
  }
}
async function layOnce(pages: Held, tabId: string, page: Page): Promise<void> {
  const before = page.shotAt
  const scene = sceneOf(page)
  const same = () => scene === sceneOf(page) && openToLayers(page)
  await pages.retake(tabId, page)
  for (let waited = 0; page.shotAt === before && same() && waited < LAY_WAITS; waited += LAY_LOOKS) {
    await new Promise<void>((go) => setTimeout(go, LAY_LOOKS))
  }
  const picture = page.shot
  if (!picture || page.shotAt === before || !same()) return
  if (!fills(await decoded(picture), picture, page.pane) || !(await painted())) return
  if (page.shot === picture && same()) page.under = { picture, scene }
}
export async function keepFresh(
  pages: Held,
  tabId: string,
  page: Page,
  going: () => boolean,
  open = false,
): Promise<void> {
  const watch = {}
  page.watching = watch
  await invoke('web_watch_drawing', { tab: tabId, on: true, sharp: open }).catch(() => undefined)
  const until = open ? Infinity : Date.now() + COVER_HIDES
  const watched = () => going() && page.live && pages.peek(tabId) === page && page.watching === watch
  while (Date.now() < until && watched()) await new Promise<void>((go) => setTimeout(go, STILL_LOOKS))
  if (page.watching !== watch) return
  page.watching = null
  await invoke('web_watch_drawing', { tab: tabId, on: false }).catch(() => undefined)
}
const newest = new WeakMap<Page, string>()
export function drew(pages: Held, tabId: string, picture: string | null): void {
  const page = pages.peek(tabId)
  if (!page?.watching || picture === null) return
  newest.set(page, picture)
  take(page, page.watching, picture, sceneOf(page))
}
function take(page: Page, watch: object, picture: string, scene: string): void {
  if (page.watching !== watch || newest.get(page) !== picture || scene !== sceneOf(page)) return
  const early = PICTURE_EVERY - (Date.now() - page.shotAt)
  if (early > 0 || stirring()) {
    setTimeout(() => take(page, watch, picture, scene), Math.min(Math.max(early, STILL_LOOKS), PICTURE_EVERY))
    return
  }
  const { shotAt } = page
  void decoded(picture).then((image) => {
    if (!image || page.watching !== watch || page.shotAt !== shotAt || scene !== sceneOf(page)) return
    const under = page.grounded && fills(image, picture, page.pane) ? { picture, scene } : null
    page.shot = picture
    page.shotAt = Date.now()
    if (under) page.under = under
  })
}
export function glance(pages: Held, tabId: string): void {
  const page = pages.peek(tabId)
  if (!page?.live || !page.shown || page.watching) return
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
export async function photographed(
  page: Page,
  asked: Promise<string | null>,
  scene: string,
  shotAt: number,
  standing: boolean,
): Promise<void> {
  void asked.then(
    async (said) => {
      if (said && standing && !(await decoded(said))) return
      if (said && page.shotAt === shotAt && scene === sceneOf(page)) {
        page.shot = said
        page.shotAt = Date.now()
      }
    },
    () => undefined,
  )
  try {
    await Promise.race([asked, new Promise<null>((go) => setTimeout(() => go(null), SHOT_WAITS))])
  } catch {
    // A platform with no way to photograph a webview. The hole keeps its own
    // ground, which is what it held before there was a picture to hold.
  }
}

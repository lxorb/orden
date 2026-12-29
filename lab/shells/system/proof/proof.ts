import type { HostEvent } from '../../../ui/host.ts'
import { host, lab } from '../host.ts'

type Run = [number, number]
interface Frame { at: number; merged: number; runs: Run[] }
interface Said { born: string; clicks: number; moves: number; touches: number; typed: string; scroll: number; playing: boolean; size: string; dpr: number; focus: boolean }

const MAGENTA = 0xff00ff
const BLUE = 0x0000ff
const RED = 0xff0000
const LIME = 0x00ff00
const EDGE = 6
let bar = 0
const result: Record<string, unknown> = {}
const events: HostEvent[] = []
const said = new Map<string, Said>()
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const el = (id: string) => document.getElementById(id)!
const frame = () => new Promise<number>(requestAnimationFrame)

async function until(test: () => boolean, ms = 8000): Promise<boolean> {
  const end = performance.now() + ms
  while (!test()) {
    if (performance.now() > end) return false
    await wait(30)
  }
  return true
}

const near = (a: number, b: number): boolean => [16, 8, 0].every((s) => Math.abs(((a >> s) & 255) - ((b >> s) & 255)) < 90)

function spans(runs: Run[], colour: number): Run[] {
  const out: Run[] = []
  let x = 0
  for (const [c, n] of runs) {
    if (near(c, colour)) {
      const last = out.at(-1)
      if (last && last[1] === x) last[1] = x + n
      else out.push([x, x + n])
    }
    x += n
  }
  return out
}

function judge(frames: Frame[], full: number) {
  const left: number[] = []
  const right: number[] = []
  let blank = 0
  let missing = 0
  let before = ''
  let changed = 0
  for (const { runs } of frames) {
    const edges = spans(runs, MAGENTA)
    if (edges.length < 2) continue
    const [a, b] = [edges[0]![1], edges.at(-1)![0]]
    const key = `${a}:${b}`
    if (key === before) continue
    before = key
    changed++
    const scale = full ? (b - a) / full : 1
    const blue = spans(runs, BLUE)[0]
    const red = spans(runs, RED).at(-1)
    if (!blue || !red) {
      missing++
      continue
    }
    left.push(Math.round(blue[0] - a - 40 * scale * devicePixelRatio))
    right.push(Math.round(b - red[1] - (40 + bar) * scale * devicePixelRatio))
    let x = 0
    for (const [c, n] of runs) {
      if (x >= a && x + n <= b && ![LIME, BLUE, RED, 0xffffff, 0xf0f0f0].some((k) => near(c, k))) blank = Math.max(blank, n)
      x += n
    }
  }
  const sum = (list: number[]) => ({ worst: list.reduce((m, v) => Math.max(m, Math.abs(v)), 0), wrong: list.filter((v) => Math.abs(v) > 1).length, list: motion ? list : list.slice(0, 60) })
  const gaps = frames.slice(1).map((one, i) => one.at - frames[i]!.at).sort((a, b) => a - b)
  return { frames: frames.length, changed, missing, blank, every: gaps[gaps.length >> 1] ?? 0, left: sum(left), right: sum(right) }
}

async function record(y: number, full: (width: number) => number, run: () => Promise<void>) {
  await lab.ask({ t: 'grab', y: Math.round(y * devicePixelRatio) })
  await run()
  await wait(200)
  const got = await lab.ask<{ adapter: string; frames: Frame[]; error?: string }>({ t: 'grabbed' })
  if (!got?.frames) return got
  result.adapter = got.adapter
  return judge(got.frames, full(0))
}

const motion = new URLSearchParams(location.search).has('motion')

function show() {
  type Sum = { worst: number; wrong: number; list: number[] }
  type Judged = { changed: number; every: number; error?: string; left: Sum; right: Sum }
  const line = (name: string, side: 'left' | 'right') => {
    const said = result[name.toLowerCase()] as Judged | string | undefined
    if (!said || typeof said === 'string' || !said.changed) return `${name}: not measured (${JSON.stringify(said)})`
    const apart = said[side].list.slice(1).map(Math.abs).filter((one) => one > 2)
    return `${name}: apart in ${apart.length} of ${said[side].list.length} frames, at most ${Math.max(0, ...apart)} pixels, a frame every ${said.every.toFixed(1)} ms`
  }
  const lines = ['How far the page and the interface are apart while they move. 0 frames means they move as one.', line('Move', 'left'), line('Resize', 'right'), line('Scale', 'right'), `Graphics: ${result.adapter ?? 'unknown'}`]
  const text = Object.assign(document.createElement('div'), { id: 'said' })
  text.append(...lines.map((one) => Object.assign(document.createElement('p'), { textContent: one })))
  document.body.append(text)
}

const mac = !(window as unknown as { chrome?: { webview?: unknown } }).chrome?.webview
async function run(id: string, code: string): Promise<unknown> {
  if (mac) return lab.ask({ t: 'script', id, code: `return await (${code})` })
  const got = (await lab.ask({ t: 'cdp', id, method: 'Runtime.evaluate', params: { returnByValue: true, awaitPromise: true, expression: code } })) as { result?: { value?: unknown } }
  return got.result?.value ?? got
}

const input = (m: object) => lab.ask({ t: 'input', ...m })
const at = (x: number, y: number) => ({ x: Math.round(x * devicePixelRatio), y: Math.round(y * devicePixelRatio) })
async function click(x: number, y: number) {
  await input({ kind: 'move', ...at(x, y) })
  await wait(60)
  await input({ kind: 'down' })
  await input({ kind: 'up' })
  await wait(250)
}

async function step(name: string, run: () => Promise<unknown>) {
  try {
    result[name] = await Promise.race([run(), wait(30000).then(() => 'timed out')])
  } catch (error) {
    result[name] = String(error)
  }
}

async function main() {
  const info = await host.start((event) => {
    events.push(event)
    if (event.on === 'title') try { said.set(event.id, JSON.parse(event.title) as Said) } catch {}
  })
  result.info = info
  if (!info.first) return
  const [one, two] = [el('one'), el('two')]
  const size = (pane: HTMLElement, x: number, w: number, h = 480) => Object.assign(pane.style, { transform: `translate(${x}px)`, width: `${w}px`, height: `${h}px` })
  size(one, 20, 420)
  size(two, 460, 420)
  const url = new URL('page.html', location.href).href.replace('localhost', '127.0.0.1')
  host.create('a', url, '')
  host.mount('a', one.firstElementChild as HTMLElement)
  host.create('b', url, 'second')
  host.mount('b', two.firstElementChild as HTMLElement)
  result.opened = await until(() => said.has('a') && said.has('b'))
  result.took = Math.round(performance.now())
  if (!motion) result.video = await until(() => said.get('a')?.playing === true)
  await wait(500)
  bar = (await run('a', 'innerWidth - document.documentElement.clientWidth')) as number
  await lab.ask({ t: 'shot', name: 'pages' })
  const row = 60 + 230

  two.style.visibility = 'hidden'
  await step('move', () => record(row, () => 408 * devicePixelRatio, async () => {
    for (let i = 0; i < 150; i++) {
      await frame()
      size(one, 20 + Math.round(200 - 200 * Math.cos(i / 12)), 420)
    }
  }))
  await step('resize', () => record(row, () => 0, async () => {
    for (let i = 0; i < 150; i++) {
      await frame()
      size(one, 20, 420 + Math.round(150 - 150 * Math.cos(i / 12)))
    }
  }))
  size(one, 20, 420)
  await wait(400)
  await step('scale', () => record(100, () => 408 * devicePixelRatio, async () => {
    for (let i = 0; i < 150; i++) {
      await frame()
      one.style.transform = `translate(20px) scale(${0.7 + 0.3 * Math.cos(i / 12)})`
    }
  }))
  if (motion) {
    one.style.visibility = 'hidden'
    show()
    return lab.tell({ t: 'shot', name: 'motion' })
  }
  one.style.transform = 'translate(20px) scale(.45)'
  one.style.borderRadius = '24px'
  one.style.overflow = 'hidden'
  await wait(400)
  await lab.ask({ t: 'shot', name: 'small' })
  await step('clickSmall', async () => {
    const before = said.get('a')!.clicks
    await click(20 + (EDGE + 140) * 0.45, 60 + 40 * 0.45)
    return said.get('a')!.clicks - before
  })
  size(one, 20, 420)
  one.style.borderRadius = ''
  one.style.overflow = ''
  two.style.visibility = ''
  await wait(500)

  await step('click', async () => {
    const before = said.get('a')!.clicks
    await click(20 + EDGE + 140, 60 + 40)
    return said.get('a')!.clicks - before
  })
  await step('type', async () => {
    await click(20 + EDGE + 140, 60 + 90)
    await input({ kind: 'text', text: 'häß字' })
    await wait(300)
    return said.get('a')!.typed
  })
  await step('typeInterface', async () => {
    el('field').focus()
    await wait(100)
    await input({ kind: 'text', text: 'up' })
    await wait(300)
    return [(el('field') as HTMLInputElement).value, said.get('a')!.typed]
  })
  await step('wheel', async () => {
    await input({ kind: 'move', ...at(460 + 200, 60 + 200) })
    await wait(80)
    await input({ kind: 'wheel', by: -240 })
    await wait(600)
    return [said.get('a')!.scroll, said.get('b')!.scroll]
  })
  await step('menuOver', async () => {
    let hits = 0
    el('item').onclick = () => hits++
    const before = said.get('a')!.clicks
    Object.assign(el('menu').style, { display: 'block', left: `${20 + EDGE + 60}px`, top: '70px' })
    await wait(300)
    await lab.ask({ t: 'shot', name: 'menu' })
    await click(20 + EDGE + 140, 60 + 60)
    el('menu').style.display = 'none'
    return { menu: hits, page: said.get('a')!.clicks - before }
  })
  await step('alert', async () => {
    void run('a', "document.body.dataset.said = confirm('Yes?')")
    const came = await until(() => events.some((e) => e.on === 'ask'), 3000)
    const ask = events.find((e) => e.on === 'ask')
    if (ask) host.answer(ask.ask, true)
    await wait(200)
    return [came, await run('a', 'document.body.dataset.said')]
  })
  await step('codecs', () => run('a', `(async()=>{const v=document.createElement('video');const o={};for(const t of ['video/mp4; codecs="avc1.42E01E"','audio/mp4; codecs="mp4a.40.2"','video/mp4; codecs="hvc1.1.6.L93.B0"','video/webm; codecs="vp9"','video/mp4; codecs="av01.0.05M.08"'])o[t]=v.canPlayType(t);for(const k of ['com.widevine.alpha','com.microsoft.playready','com.microsoft.playready.recommendation','com.apple.fps']){try{await navigator.requestMediaKeySystemAccess(k,[{initDataTypes:['cenc'],videoCapabilities:[{contentType:'video/mp4; codecs="avc1.42E01E"'}]}]);o[k]=true}catch(e){o[k]=e.name}}return o})()`))
  await step('screenshot', async () => mac ? lab.ask({ t: 'picture', id: 'a' }) : ((await lab.ask({ t: 'cdp', id: 'a', method: 'Page.captureScreenshot', params: {} })) as { data?: string })?.data?.length)
  await step('extension', async () => {
    const added = await lab.ask({ t: 'extension', id: 'a', path: 'proof/extension' })
    host.act('a', { do: 'reload' })
    await wait(2500)
    return [added, await run('a', 'document.documentElement.dataset.lab')]
  })
  await step('toWindow', async () => {
    const born = said.get('b')!.born
    const went = await host.toWindow('b', null)
    await wait(3000)
    await lab.ask({ t: 'shot', name: 'moved' })
    return { went, same: (await run('b', 'born')) === born }
  })
  await step('idle', () => lab.ask({ t: 'idle', ms: 5000 }))
  result.stats = await host.stats()
  result.events = [...new Set(events.map((e) => e.on))]
  lab.tell({ t: 'done', result })
}

if (!motion) setTimeout(() => lab.tell({ t: 'done', result: { ...result, cut: true } }), 120000)
void main().catch((error) => lab.tell({ t: 'done', result: { ...result, error: String(error) } }))

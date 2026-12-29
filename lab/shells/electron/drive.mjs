import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [program, out, ...rest] = process.argv.slice(2)
const PORT = 9377
const only = process.env.ONLY?.split(',')
mkdirSync(out, { recursive: true })
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const x = (...said) => execFileSync('xdotool', said.map(String), { encoding: 'utf8' })
const shot = (name) =>
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'x11grab', '-video_size', '1400x940', '-i', process.env.DISPLAY, '-frames:v', '1', join(out, `${name}.png`)])

const targets = async () => (await fetch(`http://127.0.0.1:${PORT}/json`)).json()

async function connect(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((done, failed) => {
    socket.onopen = done
    socket.onerror = failed
  })
  let count = 0
  const waiting = new Map()
  socket.onmessage = ({ data }) => {
    const said = JSON.parse(data)
    waiting.get(said.id)?.(said)
    waiting.delete(said.id)
  }
  const send = (method, params = {}) =>
    Promise.race([
      new Promise((done) => {
        waiting.set(++count, done)
        socket.send(JSON.stringify({ id: count, method, params }))
      }),
      wait(8000).then(() => ({ error: { message: `${method} gave no answer` } })),
    ])
  const run = async (expression) => {
    const said = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
    if (said.error) throw new Error(said.error.message)
    if (said.result.exceptionDetails) throw new Error(said.result.exceptionDetails.exception?.description ?? 'fault')
    return said.result.result.value
  }
  return { send, run, close: () => socket.close() }
}

async function until(what, ms = 6000) {
  const end = Date.now() + ms
  for (;;) {
    const found = await Promise.resolve(what()).catch(() => null)
    if (found) return found
    if (Date.now() > end) return null
    await wait(60)
  }
}

const app = spawn(program, [...rest, `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'lab-'))}`], { stdio: 'inherit' })
const isUi = (target) => target.url.startsWith('http://localhost:')
const isPage = (target) => target.url.startsWith('http://127.0.0.1:')
const ui = await connect(await until(async () => (await targets()).find(isUi), 20000))
await until(() => ui.run(`!!document.querySelector('.tab')`))
await wait(2500)
x('mousemove', 60, 900)

let opened = null
const ids = () => ui.run(`[...document.querySelectorAll('.tab')].map((tab) => tab.dataset.id)`)
const openSample = async (name) => {
  const was = await ids()
  await ui.run(`document.querySelector('.strip[data-pane="0"] .tab').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`)
  const before = new Set((await targets()).filter(isPage).map(({ id }) => id))
  await ui.run(`[...document.querySelectorAll('.side .row')].find((row) => row.textContent === ${JSON.stringify(name)}).click()`)
  const target = await until(async () => (await targets()).find((one) => isPage(one) && !before.has(one.id)))
  const page = await connect(target)
  await until(() => page.run(`document.readyState === 'complete'`))
  await wait(700)
  opened = (await ids()).find((id) => !was.includes(id))
  return page
}
const closeTab = () => ui.run(`document.querySelector('.tab[data-id="${opened}"] .cross').click()`)
const inUi = (selector) =>
  ui.run(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: screenX + r.x + r.width / 2, y: screenY + r.y + r.height / 2 } })()`)
const inPage = async (page, selector) => {
  await page.run(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' })`)
  await wait(150)
  const at = await page.run(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
  const slot = await ui.run(`(() => { const r = document.querySelector('.sheet[data-id="${opened}"] .slot').getBoundingClientRect(); return { x: screenX + r.x, y: screenY + r.y } })()`)
  return { x: slot.x + at.x, y: slot.y + at.y }
}
const click = async ({ x: left, y: top }, button = 1) => {
  x('mousemove', Math.round(left), Math.round(top))
  await wait(120)
  x('click', button)
  await wait(250)
}
const drag = async (from, to) => {
  x('mousemove', Math.round(from.x), Math.round(from.y))
  await wait(100)
  x('mousedown', 1)
  for (let step = 1; step <= 20; step++) {
    x('mousemove', Math.round(from.x + ((to.x - from.x) * step) / 20), Math.round(from.y + ((to.y - from.y) * step) / 20))
    await wait(30)
  }
  await wait(250)
  x('mouseup', 1)
  await wait(500)
}
const dialogText = () => ui.run(`document.querySelector('.dialog')?.textContent ?? null`)

const steps = {
  async typing() {
    const page = await openSample('Form and questions')
    await click(await inPage(page, '[name=name]'))
    x('type', '--delay', 30, 'abc')
    await wait(300)
    const typed = await page.run(`document.querySelector('[name=name]').value`)
    await page.run(`window.pressed = []; addEventListener('keydown', (event) => pressed.push(event.key), true)`)
    x('key', 'ctrl+k')
    const palette = await until(() => ui.run(`!!document.querySelector('.palette')`), 2000)
    await wait(300)
    x('type', '--delay', 30, 'long')
    await wait(300)
    const inPalette = await ui.run(`document.querySelector('.find-field')?.value ?? null`)
    shot('typing-palette')
    x('key', 'Escape')
    await wait(400)
    x('type', '--delay', 30, 'def')
    await wait(300)
    return { typed, palette, inPalette, after: await page.run(`document.querySelector('[name=name]').value`), pageSaw: await page.run('pressed') }
  },
  async tabKey() {
    const page = await openSample('Form and questions')
    await click(await inPage(page, '[name=name]'))
    x('key', 'Tab')
    await wait(200)
    return { focused: await page.run('document.activeElement.name') }
  },
  async questions() {
    const page = await openSample('Form and questions')
    const said = {}
    for (const kind of ['alert', 'confirm', 'prompt', 'place', 'notes']) {
      await click(await inPage(page, `[data-ask=${kind}]`))
      const text = await until(dialogText, 2500)
      if (kind === 'prompt') x('type', 'Birch')
      if (kind === 'prompt') shot('prompt')
      x('key', 'Return')
      await wait(500)
      said[kind] = { text, page: await page.run(`document.querySelector('#said').textContent`) }
    }
    return said
  },
  async select() {
    const page = await openSample('Form and questions')
    await click(await inPage(page, '[name=fruit]'))
    await wait(400)
    shot('select')
    x('key', 'Down')
    x('key', 'Return')
    await wait(300)
    return { value: await page.run(`document.querySelector('[name=fruit]').value`) }
  },
  async menu() {
    const page = await openSample('Form and questions')
    const at = await inPage(page, 'a[target=_blank]')
    await click(at, 3)
    const menu = await until(() => ui.run(`(() => { const m = document.querySelector('.menu'); if (!m) return null; const r = m.getBoundingClientRect(); return { x: screenX + r.x, y: screenY + r.y, text: m.textContent } })()`), 2500)
    shot('menu')
    x('key', 'Escape')
    await wait(200)
    return { menu, off: menu && [Math.round(menu.x - at.x), Math.round(menu.y - at.y)] }
  },
  async download() {
    const page = await openSample('Form and questions')
    await click(await inPage(page, 'a[download]'))
    const text = await until(() => ui.run(`[...document.querySelectorAll('.notice')].map((one) => one.textContent).find((one) => /downloaded/.test(one)) ?? null`), 5000)
    return { text }
  },
  async pressUnderNotice() {
    const page = await openSample('Form and questions')
    const at = await inPage(page, '[name=tick]')
    await ui.run(`document.dispatchEvent(new Event('x')); 0`)
    await click(await inPage(page, 'a[download]'))
    await until(() => ui.run(`!!document.querySelector('.notice')`), 3000)
    x('mousemove', 200, 900)
    const now = await inPage(page, '[name=tick]')
    await click(now)
    await click(await inPage(page, '[name=notes]'))
    x('type', '--delay', 30, 'under')
    await wait(200)
    const covered = await ui.run(`!!document.querySelector('.notice')`)
    return { covered, tick: await page.run(`document.querySelector('[name=tick]').checked`), notes: await page.run(`document.querySelector('[name=notes]').value`), at }
  },
  async wheel() {
    const page = await openSample('Long page')
    const at = await inPage(page, 'h1')
    x('mousemove', Math.round(at.x), Math.round(at.y + 200))
    for (let turn = 0; turn < 5; turn++) x('click', 5)
    await wait(600)
    return { top: await page.run('scrollY') }
  },
  async dragOut() {
    const page = await openSample('Drag and drop')
    const to = await inUi('.note p')
    await drag(await inPage(page, '#words'), to)
    return { note: await ui.run(`document.querySelector('.note').textContent.includes('Some words from the page')`) }
  },
  async dragIn() {
    const page = await openSample('Drag and drop')
    const from = await ui.run(`(() => { const text = document.querySelector('.note p').firstChild; const range = document.createRange(); range.setStart(text, 0); range.setEnd(text, 20); const s = getSelection(); s.removeAllRanges(); s.addRange(range); const r = range.getBoundingClientRect(); return { x: screenX + r.x + r.width / 2, y: screenY + r.y + r.height / 2 } })()`)
    await drag(from, await inPage(page, '.drop'))
    return { page: await page.run(`document.querySelector('.drop').textContent`) }
  },
  async tabToOtherSide() {
    const page = await openSample('Form and questions')
    await click(await inPage(page, '[name=name]'))
    x('type', 'kept')
    const born = await page.run('performance.timeOrigin')
    await drag(await inUi(`.tab[data-id="${opened}"] .name`), await inUi('.note'))
    shot('other-side')
    return { pane: await ui.run(`document.querySelector('.tab[data-id="${opened}"]').closest('.strip').dataset.pane`), kept: (await page.run('performance.timeOrigin')) === born, name: await page.run(`document.querySelector('[name=name]').value`) }
  },
  async pinch() {
    const page = await openSample('Long page')
    const slot = await ui.run(`(() => { const r = document.querySelector('.sheet[data-id="${opened}"] .slot').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
    const said = await page.send('Input.synthesizePinchGesture', { x: 200, y: 200, scaleFactor: 2, gestureSourceType: 'touch' })
    await wait(300)
    const own = await page.run('visualViewport.scale')
    const through = await ui.send('Input.synthesizePinchGesture', { ...slot, scaleFactor: 2, gestureSourceType: 'touch' })
    await wait(300)
    return { own, fault: said.error?.message, through: await page.run('visualViewport.scale'), throughFault: through.error?.message, interface: await ui.run('visualViewport.scale') }
  },
  async touch() {
    const page = await openSample('Pen and touch')
    const at = await inPage(page, 'canvas')
    const [left, top] = await ui.run('[screenX, screenY]')
    const point = (by) => [{ x: at.x - left + by, y: at.y - top + by, force: 0.7 }]
    await ui.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(0) })
    for (const by of [10, 20, 30]) await ui.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(by) })
    await ui.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await wait(300)
    return { page: await page.run(`document.querySelector('output').textContent`) }
  },
  async composing() {
    const page = await openSample('Form and questions')
    await click(await inPage(page, '[name=notes]'))
    await page.send('Input.imeSetComposition', { text: 'にほん', selectionStart: 3, selectionEnd: 3 })
    await wait(200)
    shot('composing')
    await page.send('Input.insertText', { text: '日本' })
    await wait(200)
    return { value: await page.run(`document.querySelector('[name=notes]').value`) }
  },
  async tip() {
    await openSample('Video and sound')
    const at = await inUi(`.sheet[data-id="${opened}"] [aria-label=More]`)
    x('mousemove', Math.round(at.x), Math.round(at.y))
    await wait(900)
    shot('tip')
    return { shown: await ui.run(`document.querySelector('.tip')?.textContent ?? null`) }
  },
  async fullPage() {
    const page = await openSample('Video and sound')
    await click(await inPage(page, 'video'))
    await page.run(`document.querySelector('video').requestFullscreen()`)
    await wait(1200)
    shot('full-page')
    const said = { full: await ui.run('document.body.dataset.full'), width: await page.run('innerWidth') }
    await page.run('document.exitFullscreen()')
    await wait(900)
    return { ...said, after: await ui.run('document.body.dataset.full') }
  },
  async toWindow() {
    const page = await openSample('Form and questions')
    await click(await inPage(page, '[name=name]'))
    x('type', 'kept')
    const born = await page.run('performance.timeOrigin')
    x('key', 'ctrl+k')
    await wait(400)
    x('type', '--delay', 20, 'new window')
    await wait(200)
    const rows = await ui.run(`[...document.querySelectorAll('.palette .row')].map((row) => row.textContent)`)
    await ui.run(`[...document.querySelectorAll('.palette .row')].find((row) => row.textContent.startsWith('Move tab to a new window')).click()`)
    await wait(3000)
    shot('new-window')
    const windows = (await targets()).filter(isUi).length
    const kept = await page.run('performance.timeOrigin').then((origin) => origin === born).catch(() => false)
    const name = kept ? await page.run(`document.querySelector('[name=name]').value`) : null
    x('type', 'more')
    await wait(300)
    const typed = kept ? await page.run(`document.querySelector('[name=name]').value`) : null
    return { rows: rows.length, windows, kept, name, typed }
  },
}

const results = {}
for (const [name, step] of Object.entries(steps)) {
  if (only && !only.includes(name)) continue
  results[name] = await Promise.race([step(), wait(45000).then(() => ({ failed: 'time' }))]).catch((fault) => ({ failed: String(fault).slice(0, 300) }))
  console.log(name, JSON.stringify(results[name]))
  if (name !== 'toWindow') await closeTab().catch(() => {})
  await wait(300)
}
writeFileSync(join(out, 'drive.json'), JSON.stringify(results, null, 2))
app.kill()
process.exit(0)

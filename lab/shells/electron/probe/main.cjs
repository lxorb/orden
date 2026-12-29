const { app, BaseWindow, WebContentsView, webContents } = require('electron')
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const page = pathToFileURL(join(__dirname, 'page.html')).href
const results = { electron: process.versions.electron, chromium: process.versions.chrome, platform: process.platform, arch: process.arch }
const look = (contents) => contents.executeJavaScript('look()')
const fill = (contents) => contents.executeJavaScript('field.value = "kept"; scrollTo(0, 300); 0')
const kept = (a, b) => !!b && a.born === b.born && a.origin === b.origin && b.field === 'kept' && !b.paused && b.count > a.count
const prefs = { webviewTag: true, contextIsolation: false }

async function interfaceIn(window, head = '') {
  const view = new WebContentsView({ webPreferences: prefs })
  window.contentView.addChildView(view)
  view.setBounds({ x: 0, y: 0, width: 800, height: 560 })
  await view.webContents.loadURL('data:text/html,' + head + '<body style="margin:0"><div id=one style="width:400px;height:500px"></div><div id=two></div>')
  return view
}

async function guestIn(view, script) {
  const got = new Promise((done) => view.webContents.once('did-attach-webview', (_event, guest) => done(guest)))
  await view.webContents.executeJavaScript(`${script}; 0`)
  const guest = await got
  await new Promise((done) => guest.once('did-finish-load', done))
  await wait(1200)
  await fill(guest)
  await wait(200)
  return guest
}

const steps = {
  async view() {
    const [from, to] = [new BaseWindow({ width: 800, height: 600 }), new BaseWindow({ width: 700, height: 500, x: 300, y: 200 })]
    const view = new WebContentsView()
    from.contentView.addChildView(view)
    view.setBounds({ x: 0, y: 0, width: 600, height: 500 })
    await view.webContents.loadURL(page)
    await wait(1200)
    await fill(view.webContents)
    await wait(200)
    const before = await look(view.webContents)
    for (let turn = 0; turn < 11; turn++) {
      ;(turn % 2 ? from : to).contentView.addChildView(view)
      await wait(120)
    }
    await wait(500)
    const after = await look(view.webContents)
    from.destroy()
    await wait(400)
    const alone = await look(view.webContents)
    const shot = await view.webContents.capturePage()
    to.destroy()
    return { kept: kept(before, after) && kept(before, alone), before, after, painted: !shot.isEmpty() }
  },
  async codecs() {
    const view = new WebContentsView()
    await view.webContents.loadURL(page)
    const said = await view.webContents.executeJavaScript(`Object.fromEntries(['video/mp4; codecs="avc1.42E01E, mp4a.40.2"', 'audio/mp4; codecs="mp4a.40.2"', 'video/mp4; codecs="hvc1.1.6.L93.B0"', 'video/mp4; codecs="av01.0.05M.08"', 'video/webm; codecs="vp9, opus"', 'audio/mpeg'].map((type) => [type, [film.canPlayType(type), MediaSource.isTypeSupported(type)]]))`)
    const widevine = await view.webContents.executeJavaScript(`navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{ initDataTypes: ['cenc'], videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"' }] }]).then(() => true, () => false)`)
    view.webContents.close()
    return { said, widevine }
  },
  async element() {
    const window = new BaseWindow({ width: 820, height: 600 })
    const view = await interfaceIn(window)
    const guest = await guestIn(view, `tag = document.createElement('webview'); tag.style = 'width:100%;height:100%'; tag.src = ${JSON.stringify(page)}; one.append(tag)`)
    const id = guest.id
    await view.webContents.executeJavaScript('two.moveBefore(tag, null); 0')
    await wait(1500)
    const alive = !!webContents.fromId(id)
    window.destroy()
    return { keptWhenMoved: alive }
  },
  async elementWithCallback() {
    const window = new BaseWindow({ width: 820, height: 600 })
    const view = await interfaceIn(window, '<script>HTMLElement.prototype.connectedMoveCallback = () => {}</script>')
    const guest = await guestIn(view, `tag = document.createElement('webview'); tag.style = 'width:100%;height:100%'; tag.src = ${JSON.stringify(page)}; one.append(tag)`)
    const id = guest.id
    const before = await look(guest)
    await view.webContents.executeJavaScript(`two.style = 'width:400px;height:500px;position:absolute;top:0;left:410px'; two.moveBefore(tag, null); 0`)
    await wait(1000)
    if (!webContents.fromId(id)) {
      window.destroy()
      return { kept: false }
    }
    const after = await look(guest)
    window.destroy()
    return { kept: kept(before, after), after }
  },
  async embed() {
    if (!('getEmbedToken' in webContents.getAllWebContents()[0])) return { offered: false }
    const [from, to] = [new BaseWindow({ width: 820, height: 600 }), new BaseWindow({ width: 820, height: 600, x: 300, y: 100 })]
    const views = [await interfaceIn(from), await interfaceIn(to)]
    const guest = webContents.create({ type: 'webview' })
    const token = guest.getEmbedToken()
    const show = (view) => view.webContents.executeJavaScript(`tag = document.createElement('embed'); tag.style = 'width:100%;height:100%'; tag.setAttribute('data-content-id', '${token}'); tag.type = 'application/x-chromium-surface-embed'; one.replaceChildren(tag); 0`)
    await show(views[0])
    await guest.loadURL(page)
    await wait(1200)
    await fill(guest)
    await wait(200)
    const before = await look(guest)
    for (let turn = 0; turn < 11; turn++) {
      await show(views[(turn + 1) % 2])
      await wait(150)
    }
    await wait(500)
    const after = await look(guest)
    from.destroy()
    await wait(500)
    const alone = await look(guest)
    const shot = (await views[1].webContents.capturePage({ x: 0, y: 0, width: 400, height: 500 })).toBitmap()
    const colours = new Set()
    for (let at = 0; at < shot.length; at += 4000) colours.add(shot.readUInt32LE(at))
    to.destroy()
    guest.close()
    return { kept: kept(before, after) && kept(before, alone), colours: colours.size, before, after, alone }
  },
  async slot() {
    const window = new BaseWindow({ width: 820, height: 600 })
    const view = await interfaceIn(window)
    const guest = await guestIn(
      view,
      `home = document.createElement('div'); document.body.append(home); root = home.attachShadow({ mode: 'open' })
       root.innerHTML = '<div id=a style="position:absolute;top:0;width:400px;height:500px"></div><div id=b style="position:absolute;top:0;left:420px;width:300px;height:500px;border-radius:30px;overflow:hidden"></div>'
       place = document.createElement('slot'); place.name = 'page'; root.getElementById('a').append(place)
       tag = document.createElement('webview'); tag.slot = 'page'; tag.style = 'width:100%;height:100%'; tag.src = ${JSON.stringify(page)}; home.append(tag)`,
    )
    const before = await look(guest)
    await view.webContents.executeJavaScript(`root.getElementById('b').append(place); 0`)
    await wait(700)
    const after = await look(guest)
    window.destroy()
    return { kept: kept(before, after), after }
  },
  async interfaceMoved() {
    const [from, to] = [new BaseWindow({ width: 820, height: 600 }), new BaseWindow({ width: 820, height: 600, x: 300, y: 100 })]
    const view = await interfaceIn(from)
    const guest = await guestIn(view, `tag = document.createElement('webview'); tag.style = 'width:100%;height:100%'; tag.src = ${JSON.stringify(page)}; one.append(tag)`)
    const before = await look(guest)
    to.contentView.addChildView(view)
    await wait(700)
    const after = await look(guest)
    from.destroy()
    to.destroy()
    return { kept: kept(before, after), after }
  },
}

app.on('window-all-closed', () => {})
void app.whenReady().then(async () => {
  const stay = new WebContentsView()
  await stay.webContents.loadURL('about:blank')
  for (const [name, step] of Object.entries(steps)) {
    results[name] = await Promise.race([step(), wait(40000).then(() => ({ failed: 'time' }))]).catch((fault) => ({ failed: String(fault) }))
    console.log(`${name} ${JSON.stringify(results[name])}`)
  }
  writeFileSync(process.env.PROBE_OUT ?? 'probe.json', JSON.stringify(results, null, 2))
  app.exit(0)
})

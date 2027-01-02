// Opens $PAGE of ../cef-codecs/page in an Electron and writes what it could play to $OUT.
const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const http = require('http')
const path = require('path')

const root = path.join(__dirname, '../cef-codecs/page')
const type = { '.html': 'text/html', '.webm': 'video/webm', '.mp4': 'video/mp4', '.m4a': 'audio/mp4', '.opus': 'audio/ogg' }
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

app.whenReady().then(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, path.normalize(new URL(request.url, 'http://x').pathname))
    if (!file.startsWith(root) || !fs.existsSync(file)) return response.writeHead(404).end()
    // In parts, as the player asks for them; without that nobody can seek.
    const bytes = fs.readFileSync(file)
    const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '') ?? []
    const last = to ? Math.min(+to, bytes.length - 1) : bytes.length - 1
    const head = { 'content-type': type[path.extname(file)] ?? 'application/octet-stream', 'accept-ranges': 'bytes' }
    if (from !== undefined) head['content-range'] = `bytes ${from}-${last}/${bytes.length}`
    response.writeHead(from === undefined ? 200 : 206, head)
    response.end(bytes.subarray(+(from ?? 0), last + 1))
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const window = new BrowserWindow({ width: 1000, height: 800 })
  window.webContents.on('render-process-gone', (_, { reason, exitCode }) => {
    console.log('the page is gone:', reason, exitCode)
    app.exit(1)
  })
  const players = {}
  const wire = window.webContents.debugger
  wire.attach('1.3')
  wire.on('message', (_, method, params) => {
    if (method !== 'Media.playerPropertiesChanged') return
    const player = (players[params.playerId] ??= {})
    for (const { name, value } of params.properties) if (/Decoder|Renderer/.test(name)) player[name] = value
  })
  await window.loadURL(`http://127.0.0.1:${server.address().port}/${process.env.PAGE ?? 'index.html'}`)
  await wire.sendCommand('Media.enable')
  const report = await window.webContents.executeJavaScript('window.report')
  const memory = app.getAppMetrics().map(({ type, memory, sandboxed, integrityLevel }) => [type, Math.round(memory.workingSetSize / 1024), sandboxed, integrityLevel])
  const all = { memory, case: process.env.CASE, electron: process.versions.electron, ...report, decoders: Object.values(players) }
  fs.mkdirSync(process.env.OUT, { recursive: true })
  fs.writeFileSync(path.join(process.env.OUT, 'report.json'), JSON.stringify(all, null, 1))
  fs.writeFileSync(path.join(process.env.OUT, 'page.png'), (await window.webContents.capturePage()).toPNG())
  app.exit(0)
})

import { app, ipcMain, Menu, nativeTheme, protocol, session, systemPreferences } from 'electron'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { AgentPages } from './agent-pages'
import { Core } from './core'
import { picked } from './dialogs'
import { extensionsCall } from './extensions'
import { serve as serveGuests } from './guests'
import { Hotkeys } from './hotkeys'
import { heardLaunch, launchOf, split } from './launch'
import { MenuBar } from './menu'
import { guard } from './permissions'
import { PRIVILEGED, Requests } from './schemes'
import { spell } from './spelling'
import { TrayKeeper } from './tray'
import { cursor, Windows } from './windows'
import { coreIn, IDENTIFIER, NAME } from './names'
import type { Frame } from './wire'

const SPACES_DIR = 'ORDEN_SPACES_DIR'
const SCHEME = 'orden'
const MAC = process.platform === 'darwin'
const ROWS_LEFT_OUT = 'NSFullScreenMenuItemEverywhere'
const LAYOUT_CHANGED = 'com.apple.Carbon.TISNotifySelectedKeyboardInputSourceChanged'
const given = split(process.argv, process.defaultApp)
let code: number | null = null
let begins: () => void = () => undefined
const begun = new Promise<void>((resolve) => {
  begins = resolve
})
let relaunch: string[] | null = null
const core = new Core({
  identifier: IDENTIFIER,
  heard: (frame) => void begun.then(() => heard(frame)),
  silent: () => {
    windows.alone = true
    requests.drop()
    windows.destroyAll()
  },
  left: (ended) => {
    if (relaunch) {
      app.relaunch({ args: [...given.shell, ...relaunch] })
      app.exit(0)
      return
    }
    app.exit(code ?? ended)
  },
})
const windows = new Windows(core.send)
const agents = new AgentPages(core.send)
const requests = new Requests(core.send, (contents) => windows.pageOf(contents))
const hotkeys = new Hotkeys((accelerator) => {
  core.send({ op: 'pressed', accelerator })
})
const tray = new TrayKeeper((row) => {
  core.send({ op: 'tray-picked', row })
})
const menuBar = new MenuBar({
  picked: (id) => {
    core.send({ op: 'menu-picked', id })
  },
  quit: (by_key) => {
    core.send({ op: 'quit', by_key })
  },
})
function program(): string {
  const named = process.env.ORDEN_ELECTRON_CORE
  if (named) return named
  const beside = join(...coreIn(process.resourcesPath, process.platform))
  if (existsSync(beside)) return beside
  const suffix = process.platform === 'win32' ? '.exe' : ''
  return join(__dirname, '..', '..', 'desktop', 'src-tauri', 'target', 'debug', `orden${suffix}`)
}
function localData(): string {
  if (process.platform === 'win32') return process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
  if (process.platform === 'darwin') return app.getPath('appData')
  const named = process.env.XDG_DATA_HOME
  return named && isAbsolute(named) ? named : join(homedir(), '.local', 'share')
}
function spaces(): string {
  const named = process.env[SPACES_DIR]
  return named && isAbsolute(named) ? named : join(localData(), IDENTIFIER, 'Spaces')
}
async function heard({ head, body }: Frame): Promise<void> {
  const reply = (id: number | null, value: unknown): void => {
    if (id != null) core.send({ op: 'reply', id, value: value ?? null })
  }
  const answered = async (id: number | null, asked: () => unknown): Promise<void> => {
    try {
      reply(id, await asked())
    } catch (error) {
      if (process.env.ORDEN_ELECTRON_TRACE) console.error('the shell could not do', head.op, error)
      reply(id, null)
    }
  }
  switch (head.op) {
    case 'hello':
      return
    case 'window-create':
      return answered(null, () => {
        windows.create(head)
      })
    case 'webview-create':
      return answered(null, () => {
        windows.attach(head)
      })
    case 'window-call':
      return answered(head.id, () => windows.windowCall(head))
    case 'webview-call':
      return answered(head.id, () => windows.webviewCall(head))
    case 'eval':
      return answered(head.id, () => windows.evaluate(head))
    case 'respond':
      requests.respond(head, body)
      return
    case 'refuse':
      requests.refuse(head.request)
      return
    case 'screen':
      return answered(head.id, () => windows.screens(head.screens))
    case 'cursor':
      return answered(head.id, cursor)
    case 'dark':
      return answered(head.id, () => nativeTheme.shouldUseDarkColors)
    case 'version':
      return answered(head.id, () => process.versions.chrome)
    case 'theme':
      nativeTheme.themeSource = head.theme === 'light' || head.theme === 'dark' ? head.theme : 'system'
      return
    case 'relaunch':
      relaunch = head.args
      return
    case 'pick':
      return answered(head.id, () => picked(windows.windowOf(head.window), head.pick))
    case 'devtools':
      return answered(head.id, () => windows.devtools(head))
    case 'extensions':
      return answered(head.id, () => extensionsCall(head.method, head.params))
    case 'agent-page':
      return answered(head.id, () => agents.open(head.page))
    case 'agent-call':
      return answered(head.id, () => agents.call(head.label, head.session, head.method, head.params))
    case 'agent-answer':
      agents.answer(head.label, head.number, head.answer)
      return
    case 'agent-close':
      agents.close(head.label)
      return
    case 'hotkey':
      return answered(head.id, () => hotkeys.hold(head.accelerator, head.on))
    case 'tray':
      return answered(null, () => {
        tray.show(head.tray)
      })
    case 'menu':
      return answered(null, () => {
        if (MAC) menuBar.show(head.rows)
      })
    case 'spelling':
      return answered(null, () => {
        spell(session.defaultSession, head.languages)
      })
    case 'stand-in':
      return answered(null, () => {
        if (MAC) Menu.sendActionToFirstResponder(`${head.action}:`)
      })
    case 'exit':
      code = head.code
      windows.alone = true
      windows.destroyAll()
      core.end()
  }
}
async function begin(): Promise<void> {
  if (MAC) systemPreferences.registerDefaults({ [ROWS_LEFT_OUT]: false })
  app.on('window-all-closed', () => undefined)
  app.on('second-instance', (_event, argv, cwd, data) => {
    core.send({ op: 'launched', ...heardLaunch(data, argv, cwd, process.defaultApp) })
  })
  app.on('open-url', (event, url) => {
    event.preventDefault()
    if (process.env.ORDEN_ELECTRON_TRACE) console.error('opened:', url.split('?')[0])
    core.send({ op: 'opened', urls: [url] })
  })
  app.on('open-file', (event, path) => {
    event.preventDefault()
    core.send({ op: 'opened', urls: [pathToFileURL(path).href] })
  })
  if (MAC) {
    app.on('before-quit', (event) => {
      if (!core.running) return
      event.preventDefault()
      core.send({ op: 'quit', by_key: false })
    })
    app.on('activate', (_event, visible) => {
      core.send({ op: 'reopen', visible })
    })
  }
  app.on('will-quit', (event) => {
    if (!core.running) return
    event.preventDefault()
    core.end()
  })
  process.on('exit', () => {
    core.kill()
  })
  process.on('uncaughtException', (error) => {
    console.error(error)
    core.kill()
    app.exit(1)
  })
  core.start(program(), given.core, { ...process.env, [SPACES_DIR]: spaces() })
  await app.whenReady()
  if (MAC) {
    systemPreferences.subscribeNotification(LAYOUT_CHANGED, () => {
      core.send({ op: 'layout' })
    })
  } else spell(session.defaultSession, app.getPreferredSystemLanguages())
  if (app.isPackaged) app.setAsDefaultProtocolClient(SCHEME)
  Menu.setApplicationMenu(
    MAC ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null,
  )
  guard(session.defaultSession)
  serveGuests()
  agents.serve()
  requests.serve()
  ipcMain.on('orden:scripts', (event) => {
    event.returnValue = event.senderFrame === event.sender.mainFrame ? windows.scriptsOf(event.sender.id) : []
  })
  ipcMain.on('orden:post', (event, message: unknown) => {
    const frame = event.senderFrame
    const webview = windows.pageOf(event.sender.id)
    if (typeof message !== 'string' || !frame || frame !== event.sender.mainFrame || webview === undefined) return
    core.send({ op: 'post', webview, url: frame.url }, Buffer.from(message))
  })
  begins()
}
app.setName(NAME)
if (process.platform === 'win32') app.setAppUserModelId(IDENTIFIER)
app.setPath('userData', join(app.getPath('appData'), IDENTIFIER, 'shell'))
protocol.registerSchemesAsPrivileged(PRIVILEGED)
if (app.requestSingleInstanceLock(launchOf(process.argv, process.defaultApp, process.env, process.cwd()))) void begin()
else app.exit(0)

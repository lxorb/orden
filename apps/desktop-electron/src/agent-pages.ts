import { BrowserWindow, ipcMain, session as sessions } from 'electron'
import type { Certificate, DownloadItem, WebContents } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { cleanName, freePath, partitionOf } from './downloads'
import { forAgents, housedSession } from './guests'
import type { AgentAnswer, AgentPage, AgentSaid, FromShell } from './wire'

const FRAME_RATE = 60
const RUN_DIALOG = '-run-dialog'
const OPENS = new Set(['http:', 'https:'])
type Give = (answer: AgentAnswer) => void
interface Held {
  label: string
  window: BrowserWindow
  contents: WebContents
  events: Set<string>
  downloads: string
  most: number
  waiting: Map<number, Give>
  next: number
}
interface RunDialog {
  frame?: { url: string }
  dialogType: string
  messageText: string
  defaultPromptText?: string
}
export function opensTo(url: string): boolean {
  if (url === 'about:blank') return true
  try {
    return OPENS.has(new URL(url).protocol)
  } catch {
    return false
  }
}
export class AgentPages {
  readonly #pages = new Map<string, Held>()
  readonly #contents = new Map<number, Held>()
  readonly #send: (head: FromShell) => void
  constructor(send: (head: FromShell) => void) {
    this.#send = send
  }
  serve(): void {
    forAgents({
      owns: (contents) => this.#contents.has(contents.id),
      refused: (contents, text) => {
        const held = this.#contents.get(contents.id)
        if (held) this.#say(held, { kind: 'refused', text })
      },
      download: (item, contents) => {
        const held = this.#contents.get(contents.id)
        if (held) this.#download(held, item)
        else item.cancel()
      },
    })
    ipcMain.on('orden:agent-prompt', (event, message: unknown, value: unknown) => {
      const held = this.#contents.get(event.sender.id)
      if (!held || event.senderFrame !== event.sender.mainFrame) {
        event.returnValue = null
        return
      }
      this.#hold(
        held,
        { dialog: 'prompt', message: String(message), default: String(value), url: event.sender.getURL() },
        (answer) => {
          event.returnValue = answer.accept ? (answer.text ?? '') : null
        },
      )
    })
  }
  async open(page: AgentPage): Promise<{ value: true } | { error: string }> {
    try {
      this.close(page.label)
      const partition = partitionOf(page.store)
      housedSession(sessions.fromPartition(partition))
      const window = new BrowserWindow({
        show: false,
        width: page.width,
        height: page.height,
        webPreferences: {
          partition,
          offscreen: true,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: false,
          spellcheck: false,
          preload: join(__dirname, 'agent-preload.cjs'),
        },
      })
      const contents = window.webContents
      const held: Held = {
        label: page.label,
        window,
        contents,
        events: new Set(page.events),
        downloads: page.downloads,
        most: page.most,
        waiting: new Map(),
        next: 0,
      }
      this.#pages.set(page.label, held)
      this.#contents.set(contents.id, held)
      this.#follow(held)
      contents.setAudioMuted(true)
      contents.setFrameRate(FRAME_RATE)
      contents.debugger.attach('1.3')
      await contents.loadURL('about:blank')
      return { value: true }
    } catch (error) {
      this.close(page.label)
      return { error: String(error) }
    }
  }
  async call(label: string, session: string | null, method: string, params: unknown): Promise<unknown> {
    const held = this.#pages.get(label)
    if (!held || held.contents.isDestroyed()) return { error: 'the page has closed' }
    try {
      const value: unknown = await held.contents.debugger.sendCommand(method, params ?? {}, session ?? undefined)
      return { value }
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    }
  }
  answer(label: string, number: number, answer: AgentAnswer): void {
    const held = this.#pages.get(label)
    const give = held?.waiting.get(number)
    if (!held || !give) return
    held.waiting.delete(number)
    give(answer)
  }
  close(label: string): void {
    const held = this.#pages.get(label)
    if (!held) return
    this.#gone(held)
    if (!held.window.isDestroyed()) held.window.destroy()
  }
  #gone(held: Held): void {
    if (this.#pages.get(held.label) !== held) return
    this.#pages.delete(held.label)
    this.#contents.delete(held.contents.id)
    for (const give of held.waiting.values()) give({ accept: false })
    held.waiting.clear()
    this.#say(held, { kind: 'closed' })
  }
  #say(held: Held, said: AgentSaid): void {
    this.#send({ op: 'agent', label: held.label, said })
  }
  #hold(
    held: Held,
    asked: Omit<Extract<AgentSaid, { kind: 'dialog' }>, 'kind' | 'number' | 'offered'> & { offered?: string[] },
    give: Give,
  ): void {
    const number = ++held.next
    held.waiting.set(number, give)
    this.#say(held, { kind: 'dialog', number, offered: [], ...asked })
  }
  #follow(held: Held): void {
    const { contents } = held
    contents.debugger.on('message', (_event, method: string, params: unknown, session?: string) => {
      if (held.events.has(method))
        this.#say(held, { kind: 'heard', method, session: session?.length ? session : null, params })
    })
    contents.setWindowOpenHandler(({ url }) => {
      this.#say(held, { kind: 'popup', url })
      return { action: 'deny' }
    })
    contents.on('will-navigate', (event) => {
      if (opensTo(event.url)) return
      event.preventDefault()
      this.#say(held, {
        kind: 'refused',
        text: `Orden stopped the page going to ${event.url}: an agent's page stays on the web`,
      })
    })
    contents.on('did-navigate', (_event, url) => {
      this.#say(held, { kind: 'address', url })
    })
    contents.on('did-navigate-in-page', (_event, url, main) => {
      if (main) this.#say(held, { kind: 'address', url })
    })
    contents.on('page-title-updated', (_event, title) => {
      this.#say(held, { kind: 'title', title })
    })
    contents.on('did-start-loading', () => {
      this.#say(held, { kind: 'loading', loading: true })
    })
    contents.on('did-stop-loading', () => {
      this.#say(held, { kind: 'loading', loading: false })
    })
    const dialogs: NodeJS.EventEmitter = contents
    dialogs.removeAllListeners(RUN_DIALOG)
    dialogs.on(RUN_DIALOG, (info: RunDialog, answer: (ok: boolean, text: string) => void) => {
      const dialog = info.dialogType === 'confirm' || info.dialogType === 'prompt' ? info.dialogType : 'alert'
      this.#hold(
        held,
        { dialog, message: info.messageText, default: info.defaultPromptText ?? null, url: info.frame?.url ?? '' },
        (said) => {
          answer(said.accept, said.text ?? '')
        },
      )
    })
    contents.on('will-prevent-unload', (event) => {
      event.preventDefault()
      this.#say(held, { kind: 'refused', text: 'The page asked to stay, and Orden left it as the agent asked' })
    })
    contents.on('login', (event, details, info, callback) => {
      event.preventDefault()
      this.#hold(held, { dialog: 'sign-in', message: info.realm, default: null, url: details.url }, (said) => {
        if (said.accept) callback(said.username ?? '', said.password ?? '')
        else callback()
      })
    })
    contents.on('select-client-certificate', (event, url, offered: Certificate[], callback) => {
      event.preventDefault()
      this.#hold(
        held,
        { dialog: 'certificate', message: '', default: null, url, offered: offered.map((one) => one.subjectName) },
        (said) => {
          const go = callback as (chosen?: Certificate) => void
          go(said.chosen == null ? undefined : offered[said.chosen])
        },
      )
    })
    contents.on('render-process-gone', () => {
      this.close(held.label)
    })
    contents.once('destroyed', () => {
      this.#gone(held)
    })
  }
  #download(held: Held, item: DownloadItem): void {
    mkdirSync(held.downloads, { recursive: true })
    const path = freePath(held.downloads, cleanName(item.getFilename()))
    item.setSavePath(path)
    const url = item.getURL()
    let large = item.getTotalBytes() > held.most
    if (large) {
      item.cancel()
      this.#say(held, { kind: 'download', url, path, state: 'too-large' })
      return
    }
    this.#say(held, { kind: 'download', url, path, state: 'going' })
    item.on('updated', () => {
      if (item.getReceivedBytes() <= held.most) return
      large = true
      item.cancel()
    })
    item.once('done', (_event, state) => {
      const ended = large ? 'too-large' : state === 'completed' ? 'done' : 'failed'
      this.#say(held, { kind: 'download', url, path, state: ended })
    })
  }
}

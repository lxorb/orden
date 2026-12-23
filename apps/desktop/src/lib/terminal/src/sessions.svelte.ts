import { type PressedKey, webPages } from '@orden/contracts'
import TextSearch from 'lucide/dist/esm/icons/text-search.mjs'
import ClipboardPaste from 'lucide/dist/esm/icons/clipboard-paste.mjs'
import Copy from 'lucide/dist/esm/icons/copy.mjs'
import Eraser from 'lucide/dist/esm/icons/eraser.mjs'
import SquareDashedText from 'lucide/dist/esm/icons/square-dashed-text.mjs'
import Unplug from 'lucide/dist/esm/icons/unplug.mjs'
import type { Usage } from '@orden/online/load'
import { FitAddon } from '@xterm/addon-fit'
import { type ISearchOptions, SearchAddon } from '@xterm/addon-search'
import { SerializeAddon } from '@xterm/addon-serialize'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { type ITheme, Terminal } from '@xterm/xterm'
import { chrome } from '../../theme/src/api'
import {
  dragged,
  isExplorerDrag,
  isFileDrop,
  isTreeDrag,
  listenOver,
  outsideRows,
  busy,
  showCombination,
  DIVIDER,
  menu,
  type MenuEntry,
} from '../../ui-kit/src/api'
import '@xterm/xterm/css/xterm.css'
import { untrack } from 'svelte'
import { copyText } from '../../ui-controls/src/api'
import { identifier, invoke, localDate, platform, samePath } from '../../platform/src/api'
import { notify } from '../../notify/src/api'
import { eachAlone, owes } from '../../parting/src/api'
import { BY_ID, shortcuts } from '../../shortcuts/src/api'
import { hostReached } from './remote/hosts'
import { remote } from './remote/hosts.svelte'
import { madeNow, markMade } from './remote/open'
import { isPlain, markPlain } from './remote/plain'
import { isMadeName, isOnlineTab, termName } from '../../online-terms/src/api'
import { Arrival, type Status } from './online/arrival.svelte'
import { LocalEcho } from './online/echo-view'
import { marks } from './online/marks.svelte'
import { resumeCommand } from './online/resume'
import type { Tab } from '../../documents/src/api'
import { workspace, tabAsk } from '../../workspace/src/api'
import {
  dropHistory,
  fitted,
  type History,
  historyOf,
  keepHistory,
  keepReopened,
  moveLegacy,
  type Place,
  restoredAbove,
  restoredLine,
  shelveHistory,
} from './history'
import type { Picture } from './images'
import { actingOf, appRoute, imageKey, imageKeyTyped, type Route, routeKey, shellRoute, typedBy } from './keys'
import { type Both, bothOf, keysOf } from './both'
import { Whereabouts } from './whereabouts'
import { findColours, monospace, terminalContrast, terminalGround, terminalTheme } from './look'
import { type Left, pastesItself, promptEnd, reporting, tidied } from './modes'
import { Front, terminalName } from './naming'
import { AddressLinks, chosenText } from './links'
import { asksFirst, cdLine, imageIn, imageKindAt, imageKindOf, linesIn, pasted, spokenPaths } from './paste'
import { type Run, sessions, type Shell } from './running'
import { clipboardWrite, type Notice, osc777Notice, osc9Notice } from './signals'
import { shellName, shells, SIZES, type Way } from './shells.svelte'
import { endKept, type Machine, PtySource, remoteShell, type Said, type Source } from './source'
import { folderAsked, hostIdOf, hostShell, readSpec, reportedFolder, type Spec, writeSpec } from './spec'

const SCROLLBACK = 5000
const QUIET = 2000
const FLOOD = 10_000
const RESTING = 300
const KERNEL_SAYS = ['linux', 'macos']
const AFTER_ENTER = 500
const ASK_AFTER = 300
const ASK_EVERY = 1000
const NOTICE_EVERY = 4000
const OFFERED_FOR = 60_000
const RELINK_GRACE = 5000
const CONNECTED_AFTER = 10_000
const FIRST_RETRY = 1000
const LONGEST_RETRY = 15_000
const MOST_RETRIES = 40
const STILL_TYPING = 1000
function held(key: string): Promise<boolean> {
  if (!key) return Promise.resolve(false)
  return invoke<unknown>('pty_held', { key }).then(
    (found) => found === true,
    () => false,
  )
}
function holds(host: string): boolean {
  return !isPlain(host) && !remote.byId(host)?.command
}
function windowsPty(): { backend: 'conpty'; buildNumber: number } | undefined {
  if (platform() !== 'windows') return undefined
  const os = (window as { __TAURI_OS_PLUGIN_INTERNALS__?: { version?: string } }).__TAURI_OS_PLUGIN_INTERNALS__
  const build = Number(os?.version?.split('.')[2])
  return { backend: 'conpty', buildNumber: Number.isFinite(build) ? build : 22000 }
}
export interface Asking extends Both {
  key: string
  label: string
  pressed: PressedKey
}
const labelOf = (id: string) => BY_ID.get(id)?.label() ?? id
function pressedOf(event: KeyboardEvent): PressedKey {
  return {
    key: event.key,
    code: event.code,
    ctrl: event.ctrlKey,
    shift: event.shiftKey,
    alt: event.altKey,
    repeat: false,
    down: true,
  }
}
function commandOf(event: KeyboardEvent): string | null {
  const chord = event.ctrlKey || event.metaKey || event.altKey || /^F\d+$/.test(event.key)
  return chord ? (shortcuts.commandOn(event)?.id ?? null) : null
}
async function typeReady(): Promise<void> {
  await Promise.race([
    document.fonts.load(`${shells.size}px ${monospace()}`).catch(() => undefined),
    new Promise((settle) => setTimeout(settle, 1000)),
  ])
}
class Session {
  readonly host = document.createElement('div')
  readonly term: Terminal
  private readonly fitting = new FitAddon()
  private readonly searching = new SearchAddon()
  private readonly serializing = new SerializeAddon()
  private shell = $state.raw<Shell>({ is: 'idle', run: null })
  readonly online: boolean
  private onlineKey = ''
  private screened = false
  private readonly notes: string[] = []
  private mayType = $state(true)
  private applying = false
  private relinking = $state(false)
  private relinkSlow: ReturnType<typeof setTimeout> | undefined
  private stillHeld = false
  private tries = 0
  private retrying: ReturnType<typeof setTimeout> | undefined
  live = $state(true)
  machine = $state<Machine | null>(null)
  readonly arrival = new Arrival()
  resumable = $state<string | null>(null)
  private readonly echo: LocalEcho | null
  offered = $state<string | null>(null)
  private offerGoes: ReturnType<typeof setTimeout> | undefined
  private lastNotice = -Infinity
  private started = 0
  private opened = false
  private stirred = -Infinity
  private fellBack = false
  private outgoing: { data: string; binary: boolean }[] = []
  private sending = false
  private spawning: Promise<unknown> = Promise.resolve()
  private resting: ReturnType<typeof setTimeout> | undefined
  private changed = false
  private since = 0
  private drawn = false
  private measuredNow: () => void = () => undefined
  private readonly measured = new Promise<void>((go) => (this.measuredNow = go))
  private whole = false
  private coming: Promise<History | null> | null = null
  private replaying = false
  private behind: [Uint8Array, () => void][] | null = null
  private marks = false
  private waitingIdle: ReturnType<typeof setTimeout> | undefined
  private front = new Front(false)
  private asking: ReturnType<typeof setTimeout> | undefined
  private asked = 0
  private underneath: string | null = null
  private unmatched: string | null = null
  private readonly unwatch: () => void
  private boxed = ''
  private retelling = 0
  private readonly whereabouts = new Whereabouts()
  private hidden = false
  private readonly watching = new ResizeObserver((seen) => {
    const box = seen.at(-1)?.contentRect
    if (!box?.width || !box.height) return
    const size = `${Math.round(box.width)}x${Math.round(box.height)}`
    if (size === this.boxed) return
    requestAnimationFrame(() => {
      if (this.fit()) this.boxed = size
    })
  })
  writer = $state(true)
  private get pty(): string | null {
    return this.shell.run?.id ?? null
  }
  private get source(): Source | null {
    return this.shell.run?.source ?? null
  }
  private get closed(): boolean {
    return this.shell.is === 'closed'
  }
  get offline(): boolean {
    return this.shell.is === 'away'
  }
  get ended(): boolean {
    return this.shell.is === 'exited'
  }
  get finished(): boolean {
    return this.online && (this.ended || this.arrival.gone)
  }
  get current(): boolean {
    return this.online ? this.live : this.shell.is === 'running'
  }
  get runningPty(): string | undefined {
    return this.online || this.shell.is !== 'running' ? undefined : this.shell.run.id
  }
  get status(): Status | null {
    if (this.offline) return { press: 'Reconnect' }
    if (this.online && !this.live) return this.arrival.status
    if (this.ended) return this.mayType ? { press: 'Restart' } : null
    return 'joining' in this.shell && this.shell.joining ? { waiting: 'connecting' } : null
  }
  finding = $state(false)
  query = $state('')
  found = $state({ count: 0, at: -1 })
  constructor(readonly tab: Tab) {
    this.online = isOnlineTab(tab)
    this.live = !this.online
    this.host.className = 'orden-terminal'
    const conpty = windowsPty()
    this.term = new Terminal({
      allowProposedApi: true,
      scrollback: SCROLLBACK,
      fontFamily: monospace(),
      fontSize: shells.size,
      lineHeight: 1.15,
      cursorStyle: 'bar',
      cursorWidth: 2,
      cursorInactiveStyle: 'outline',
      minimumContrastRatio: terminalContrast(),
      rightClickSelectsWord: false,
      theme: laid(terminalTheme(document.documentElement, !shells.themed)),
      linkHandler: {
        activate: () => undefined,
        hover: (_event, uri) => (this.pointed = uri),
        leave: () => (this.pointed = null),
      },
      ...(conpty ? { windowsPty: conpty } : {}),
    })
    this.echo = this.online
      ? new LocalEcho(
          this.term,
          () => this.live && this.mayType && this.front.program === null && !this.ended && this.resumable === null,
        )
      : null
    this.term.loadAddon(this.fitting)
    this.term.loadAddon(this.searching)
    this.term.loadAddon(this.serializing)
    this.term.loadAddon(new Unicode11Addon())
    this.term.unicode.activeVersion = '11'
    this.term.registerLinkProvider(new AddressLinks(this.term, (uri) => (this.pointed = uri)))
    this.term.onData((data) => this.typed(data, false))
    this.term.onBinary((data) => this.typed(data, true))
    this.term.onResize(({ cols, rows }) => this.sized(cols, rows))
    this.term.attachCustomKeyEventHandler((event) => this.pressed(event))
    this.term.parser.registerOscHandler(7, (data) => this.reported(7, data))
    this.term.parser.registerOscHandler(9, (data) =>
      data.startsWith('9;') ? this.reported(9, data) : this.noticed(osc9Notice(data)),
    )
    this.term.parser.registerOscHandler(777, (data) => this.noticed(osc777Notice(data)))
    this.term.parser.registerOscHandler(52, (data) => this.clipboard(data))
    this.term.onBell(() => this.noticed({ title: null, body: '' }))
    this.term.onTitleChange((title) => this.titled(title))
    this.searching.onDidChangeResults(({ resultIndex, resultCount }) => {
      this.found = { count: resultCount, at: resultIndex }
    })
    this.host.addEventListener('paste', (event) => this.pasting(event), true)
    this.host.addEventListener('mouseup', () => this.copyChosen())
    listenOver(this.host, (event) => {
      if (!takesDrop(event.dataTransfer)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    })
    this.host.addEventListener('drop', (event) => this.dropped(event))
    this.host.addEventListener(
      'mousedown',
      (event) => {
        if (event.button === 2) event.stopPropagation()
      },
      true,
    )
    this.host.addEventListener('mousedown', (event) => this.pressLink(event), true)
    this.host.addEventListener('mouseup', (event) => this.releaseLink(event), true)
    for (const name of ['click', 'auxclick'] as const) {
      this.host.addEventListener(name, (event) => this.spentLink(event), true)
    }
    this.host.addEventListener(
      'contextmenu',
      (event) => {
        event.stopPropagation()
        this.showMenu(event)
      },
      true,
    )
    this.watching.observe(this.host)
    this.unwatch = $effect.root(() => {
      $effect(() => {
        const spec = this.spec()
        const shell = this.tab.name
        const host = hostIdOf(spec.shell)
        if (host !== null) remote.byId(host)
        untrack(() => this.named(spec, shell))
      })
    })
  }
  private named(spec = this.spec(), shell = this.tab.name) {
    if (this.online) {
      const file = termName(shell)
      const name = isMadeName(file)
        ? terminalName({
            given: null,
            title: this.front.title,
            program: this.front.program,
            shell: file,
            folder: null,
          })
        : file
      this.running(name, this.front.program, null, null)
      marks.set(this.tab.id, this.machine)
      return
    }
    const host = hostIdOf(spec.shell)
    if (host !== null) {
      const about = remote.byId(host)
      this.running(spec.name ? null : (about?.name ?? shell), null, host, about?.colour ?? null)
      return
    }
    const program = this.front.program
    const name = spec.name
      ? null
      : terminalName({
          given: null,
          title: this.front.title,
          program,
          shell,
          folder: spec.folder,
        })
    this.running(name, program, null, null)
  }
  private running(name: string | null, program: string | null, host: string | null, colour: string | null) {
    const now = this.tab.running
    const same = now?.name === name && now.program === program && now.host === host && now.colour === colour
    if (!same) this.tab.running = { name, program, host, colour }
  }
  private onLine = false
  private atPrompt = false
  private heardTyped(data: string) {
    if (notTyped(data)) return
    const last = data.slice(Math.max(data.lastIndexOf('\r'), data.lastIndexOf('\x03'), data.lastIndexOf('\x15')) + 1)
    if (last !== data || last === '') this.onLine = last !== ''
    else this.onLine = true
  }
  private lineHeld(): boolean {
    return this.onLine || !this.atPrompt
  }
  async goTo(folder: string): Promise<boolean> {
    const source = this.source
    const shell = this.spec().shell
    if (this.remote || this.underneath !== null || shell.startsWith('wsl:')) return false
    if (this.pty === null || !(source instanceof PtySource) || this.lineHeld() || this.left().alternate) return false
    const line = cdLine(folder, shell)
    if (line === null) return false
    const here = (await source.where()) ?? this.spec().folder
    if (here !== null && samePath(here, folder)) return false
    if (await source.busy()) return false
    if (source !== this.source || this.lineHeld()) return false
    this.outgoing.push({ data: `${line}\r`, binary: false })
    this.atPrompt = false
    void this.send()
    return true
  }
  private get remote(): boolean {
    return this.online || hostIdOf(this.spec().shell) !== null
  }
  private titled(title: string) {
    if (this.online) return
    if (this.front.titled(title)) this.askSoon()
    this.named()
  }
  private get reachedHere(): boolean {
    return this.remote && this.underneath === null
  }
  private askSoon(after = ASK_AFTER) {
    if (this.asking !== undefined || this.spec().shell.startsWith('wsl:') || this.reachedHere) return
    const wait = Math.max(after, this.asked + ASK_EVERY - Date.now())
    this.asking = setTimeout(() => {
      this.asking = undefined
      void this.askFront()
    }, wait)
  }
  private async askFront() {
    const pty = this.pty
    const source = this.source
    if (pty === null || !(source instanceof PtySource)) return
    this.asked = Date.now()
    const found = await source.program()
    if (pty !== this.pty || found === undefined) return
    this.front.looked(found)
    this.named()
    if (found !== 'ssh') {
      this.unmatched = null
      this.giveBack()
    } else if (this.underneath !== null || hostIdOf(this.spec().shell) === null) void this.adopt(pty, source)
  }
  private async adopt(pty: string, source: PtySource) {
    const reached = await source.ssh()
    if (pty !== this.pty) return
    const said = JSON.stringify(reached)
    if (this.underneath === null && (reached === null || said === this.unmatched)) return
    const fresh = !remote.read
    await remote.ready()
    let host = reached && hostReached(remote.hosts, reached)
    if (reached && !host && !fresh) {
      await remote.refresh()
      host = hostReached(remote.hosts, reached)
    }
    if (!host) this.unmatched = said
    if (this.underneath !== null && host?.id === source.reached) return
    const still = await source.ssh()
    if (pty !== this.pty || JSON.stringify(still) !== JSON.stringify(reached)) return
    if (this.underneath !== null) {
      if (host?.id === source.reached) return
      this.giveBack()
    }
    const spec = this.spec()
    if (!host || hostIdOf(spec.shell) !== null) return
    this.underneath = spec.shell
    source.reached = host.id
    remote.reached(host.id)
    this.respec({ ...spec, shell: hostShell(host.id), via: spec.shell })
  }
  private giveBack() {
    const shell = this.underneath
    if (shell === null) return
    this.underneath = null
    if (this.source instanceof PtySource) this.source.reached = null
    const spec: Spec = { ...this.spec(), shell }
    delete spec.via
    this.respec(spec)
  }
  private spec(): Spec {
    return (
      readSpec(this.tab.doc) ?? {
        shell: shells.chosen?.id ?? '',
        folder: folderAsked(this.tab.doc),
        key: '',
        name: null,
      }
    )
  }
  private respec(spec: Spec) {
    this.tab.note.replace(writeSpec(spec), false)
    workspace.scheduleSession()
  }
  private place(): Place {
    return this.online ? { space: null, key: this.onlineKey } : placeOf(this.tab)
  }
  async attach(place: HTMLElement, focus: boolean): Promise<void> {
    place.append(this.host)
    if (!this.opened) {
      this.opened = true
      this.coming ??= this.lastScreen()
      const [history] = await Promise.all([this.coming, typeReady()]).catch((error: unknown) => {
        this.opened = false
        this.coming = null
        throw error
      })
      if (!this.host.isConnected) {
        this.opened = false
        return
      }
      this.coming = null
      this.term.open(this.host)
      this.drawn = true
      this.replay(history)
    }
    if (focus) this.focus()
  }
  private async lastScreen(): Promise<History | null> {
    if (this.online) {
      const { cacheKey } = await import('./online/source')
      this.onlineKey = await cacheKey(this.tab.doc, this.tab.path)
      return this.onlineKey && shells.restoring ? historyOf(this.place()) : null
    }
    const spec = this.spec()
    if (!spec.key || this.twin(spec.key)) {
      const key = identifier()
      if (this.remote) markMade(key)
      this.respec({ ...spec, key })
      return null
    }
    this.stillHeld = await held(spec.key)
    return shells.restoring && !this.stillHeld && !this.closed ? historyOf(this.place()) : null
  }
  private twin(key: string): boolean {
    return [...sessions.values()].some((other) => other !== this && other.opened && other.spec().key === key)
  }
  private replay(history: History | null) {
    const fitted = () => {
      this.replaying = false
      this.fit()
    }
    if (!history) {
      this.whole = !this.stillHeld
      fitted()
      this.begin()
      return
    }
    this.replaying = true
    const { cols, rows } = history
    if (cols >= 2 && cols <= 1000 && rows >= 1 && rows <= 500) this.term.resize(cols, rows)
    if (this.online) {
      this.term.write(history.text, () => {
        this.whole = true
        fitted()
        this.begin()
      })
      return
    }
    const when = localDate(history.at, { dateStyle: 'medium', timeStyle: 'short' })
    const words = `Restored ${when}`
    this.term.write(history.text, () => {
      this.whole = true
      const off = tidied(this.left(), false)
      fitted()
      const under = platform() === 'windows' ? restoredAbove(words, this.term.rows) : restoredLine(words)
      this.term.write(off + under, () => this.begin())
    })
  }
  private begin() {
    if (!this.online && this.remote && !madeNow(this.spec().key) && !this.stillHeld) this.wait()
    else void this.start()
  }
  private wait() {
    this.shell = { is: 'away', run: this.shell.run }
  }
  reconnect() {
    if (this.online) {
      if (!this.drawn) return
      this.source?.end()
      void this.start()
      this.focus()
      return
    }
    if (this.pty !== null || !this.drawn) return
    const host = hostIdOf(this.spec().shell)
    if (host !== null) remote.connected(host)
    this.term.write(`${tidied(this.left(), false)}\r\n`)
    void this.start()
    this.focus()
  }
  async usage(): Promise<Usage | null> {
    return (await this.source?.usage?.()) ?? null
  }
  private broke() {
    this.stirred = Date.now()
    this.term.write('', () => {
      const off = this.status && tidied(this.left(), true, false)
      if (off) this.term.write(off)
      this.printed()
    })
  }
  private entered(data: string): boolean {
    return data === '\r' && Date.now() - this.stirred >= STILL_TYPING
  }
  retry() {
    if (this.ended && (this.live || !this.online)) {
      this.startAgain()
      this.focus()
      return
    }
    if (this.arrival.holder !== null) {
      this.source?.take?.()
      return
    }
    if (!this.arrival.gone) {
      this.reconnect()
      return
    }
    workspace.activeTabId = this.tab.id
    void import('./online/open').then(async ({ openOnline }) => {
      if (await openOnline(true)) workspace.close(this.tab.id, false)
    })
  }
  private left(): Left {
    return { modes: this.term.modes, alternate: this.term.buffer.active.type === 'alternate' }
  }
  agentBlocked(): { why: string; lasting: boolean } | null {
    if (!this.online) {
      if (!this.current) return { why: 'its shell is not running', lasting: false }
      return this.writer ? null : { why: 'it is typed into in another window', lasting: true }
    }
    const holder = this.arrival.holder
    if (holder !== null) {
      const by = holder.by || 'another device'
      return {
        why: `${by} holds this session: the reader takes it back with Take over`,
        lasting: true,
      }
    }
    if (this.arrival.failure !== null) return { why: this.arrival.failure, lasting: true }
    if (this.offline || !this.live || this.relinking) {
      return { why: 'it is not connected to its machine', lasting: false }
    }
    if (this.ended) return { why: 'its shell ended', lasting: false }
    if (!this.mayType) {
      return { why: "its machine's owner keeps typing in it to themselves", lasting: true }
    }
    return null
  }
  ready(patience: number, signal: AbortSignal): Promise<void> {
    return new Promise((go) => {
      const done = () => {
        clearTimeout(late)
        signal.removeEventListener('abort', done)
        stop()
        go()
      }
      const late = setTimeout(done, signal.aborted ? 0 : patience)
      signal.addEventListener('abort', done)
      const stop = $effect.root(() => {
        $effect(() => {
          const blocked = this.agentBlocked()
          if (blocked === null || blocked.lasting) done()
        })
      })
    })
  }
  get agentHeld(): boolean {
    return this.arrival.holder !== null
  }
  agentTyped(data: string): string | null {
    const blocked = this.agentBlocked()
    if (blocked !== null) return blocked.why
    if (!this.online) {
      this.typed(data, false)
      return null
    }
    this.resumable = null
    this.echo?.typed(data)
    this.outgoing.push({ data, binary: false })
    void this.send()
    return null
  }
  startAgain(): void {
    if (!this.ended) return
    this.term.write('\r\n')
    if (!this.online) {
      void this.start()
      return
    }
    this.stirs()
    this.source?.again?.()
  }
  detach() {
    this.remember()
    this.host.remove()
  }
  focus() {
    if (this.drawn && !this.hidden) this.term.focus()
  }
  show(on: boolean, focus: boolean) {
    this.hidden = !on
    if (on && focus) this.focus()
    else if (!on && this.host.contains(document.activeElement)) requestAnimationFrame(() => this.letGo())
  }
  private letGo() {
    const at = document.activeElement
    if (this.hidden && at instanceof HTMLElement && this.host.contains(at)) at.blur()
  }
  fit(): boolean {
    if (!this.drawn || this.replaying || !this.host.isConnected) return false
    const size = this.fitting.proposeDimensions()
    if (!size || Number.isNaN(size.cols) || Number.isNaN(size.rows)) return false
    this.fitting.fit()
    this.measuredNow()
    return true
  }
  size(pixels: number) {
    this.term.options.fontSize = pixels
    this.fit()
  }
  repaint(theme: ITheme, family: string, contrast: number) {
    this.term.options.theme = theme
    if (this.term.options.minimumContrastRatio !== contrast) {
      this.term.options.minimumContrastRatio = contrast
    }
    if (this.term.options.fontFamily !== family) {
      this.term.options.fontFamily = family
      this.fit()
    }
  }
  get detachable(): boolean {
    const { run } = this.shell
    return !this.online && run !== null && (hostIdOf(this.spec().shell) === null || run.host !== null)
  }
  takeOver() {
    if (this.writer || this.online) return
    this.source?.take?.()
  }
  detachSession() {
    if (!this.detachable) return
    this.source?.detach?.()
    this.shell = { is: 'closed', run: null }
    workspace.close(this.tab.id)
  }
  end() {
    clearTimeout(this.retrying)
    clearTimeout(this.relinkSlow)
    clearTimeout(this.resting)
    clearTimeout(this.waitingIdle)
    clearTimeout(this.asking)
    clearTimeout(this.offerGoes)
    this.unwatch()
    const place = this.place()
    if (this.online) {
      this.remember()
    } else if (this.settled || !shells.restoring) {
      dropHistory(place, shells.restoring ? this.snapshot() : null)
    } else {
      shelveHistory(place)
    }
    if (this.source) this.source.end()
    else if (!this.online && !this.closed && !this.ended) this.endUnseen()
    this.shell = { is: 'closed', run: null }
    this.arrival.stop()
    marks.delete(this.tab.id)
    clearTimeout(this.resting)
    this.watching.disconnect()
    this.echo?.dispose()
    this.term.dispose()
    this.host.remove()
  }
  private endUnseen() {
    const { shell, key, via } = this.spec()
    const host = hostIdOf(shell)
    if (!key || this.twin(key)) return
    if (host === null || via || this.stillHeld) endKept(key)
    else if (holds(host) && (this.started > 0 || !madeNow(key)))
      void invoke('remote_end', { host, key }).catch(() => undefined)
  }
  remember() {
    clearTimeout(this.resting)
    this.resting = undefined
    if (!this.changed || !this.settled || !shells.restoring) return
    const history = this.snapshot()
    if (!history) return
    this.changed = false
    this.since = 0
    if (history.text) keepHistory(this.place(), history)
    else dropHistory(this.place(), null)
  }
  screenNow(): { text: string; cols: number } | null {
    if (!this.drawn) return null
    const buffer = this.term.buffer.active
    const lines: string[] = []
    for (let y = buffer.viewportY; y < buffer.viewportY + this.term.rows; y++)
      lines.push(buffer.getLine(y)?.translateToString(true) ?? '')
    while (lines.length && !lines[lines.length - 1]?.trim()) lines.pop()
    return lines.length ? { text: lines.join('\n'), cols: this.term.cols } : null
  }
  private get settled(): boolean {
    return this.whole && this.retelling === 0
  }
  private snapshot(): History | null {
    const text = fitted((lines) =>
      this.serializing.serialize({ scrollback: lines, excludeModes: true, excludeAltBuffer: true }),
    )
    if (text === null || (!text && this.left().alternate)) return null
    return { cols: this.term.cols, rows: this.term.rows, at: Date.now(), text }
  }
  private clear() {
    this.term.write('', () => {
      if (this.closed) return
      this.term.clear()
      this.changed = true
      this.remember()
    })
  }
  private printed() {
    if (this.closed) return
    this.changed = true
    const now = Date.now()
    this.since ||= now
    clearTimeout(this.resting)
    this.resting = setTimeout(() => this.remember(), Math.min(QUIET, this.since + FLOOD - now))
  }
  private async start(): Promise<void> {
    if (this.closed) return
    this.underneath = null
    this.unmatched = null
    const spec = this.spec()
    if (spec.via) {
      delete spec.via
      this.respec(spec)
    }
    this.started += 1
    const id = `${this.tab.id}-${this.started}`
    clearTimeout(this.retrying)
    this.writer = true
    const run: Run = { id, since: Date.now(), source: null, host: null }
    this.shell = { is: 'starting', joining: this.offline && !this.online, run }
    if (this.online) this.arrival.begin()
    this.front = new Front(spec.shell.startsWith('wsl:'))
    this.atPrompt = false
    this.named()
    this.spawning = this.spawn(run).catch(() => (this.pty === id ? this.failed(spec) : undefined))
    await this.spawning
  }
  private async spawn(run: Run): Promise<void> {
    const { id } = run
    if (hostIdOf(this.spec().shell) !== null) await remote.refresh()
    const made = this.online ? { source: await this.onlineSource(), host: null } : this.ptySource(id, this.spec())
    if (this.shell.is !== 'starting' || this.pty !== id) return
    this.shell = { ...this.shell, run: { ...run, ...made } }
    await this.measured
    if (this.pty !== id) return
    this.fit()
    const { cols, rows } = this.term
    await made.source.start(cols, rows, (what) => this.heard(id, what))
    if (this.pty !== id) return
    if (this.shell.is === 'starting') this.shell = { ...this.shell, is: 'running' }
    if (this.term.cols !== cols || this.term.rows !== rows) this.sized(this.term.cols, this.term.rows)
  }
  private async onlineSource(): Promise<Source> {
    const { onlineSource } = await import('./online/source')
    return onlineSource(
      () => this.tab.path,
      () => this.tab.doc,
      {
        tab: () => this.tab.id,
        front: () => this.inFront && workspace.activeTabId === this.tab.id,
        offer: (url) => this.offer(url),
      },
    )
  }
  private ptySource(id: string, spec: Spec): Pick<Run, 'host'> & { source: Source } {
    const at = hostIdOf(spec.shell)
    const host = at !== null && holds(at) ? at : null
    const plain = at !== null && host === null
    return {
      host,
      source: new PtySource(id, spec.shell, spec.folder, this.remote, spec.key || id, plain, spec.name),
    }
  }
  private stirs() {
    const now = this.shell
    if (now.is === 'exited' && now.run) this.shell = { is: 'running', joining: false, run: now.run }
    else if ('joining' in now && now.joining) this.shell = { ...now, joining: false }
  }
  private async failed(spec: Spec) {
    const failed: Shell = { is: 'idle', run: null }
    this.shell = failed
    this.broke()
    if (this.remote) {
      this.say(`Could not connect to ${this.tab.shown}`)
      this.wait()
      return
    }
    await shells.ask()
    if (this.shell !== failed) return
    const instead = shells.chosen
    if (!this.fellBack && instead && instead.id !== spec.shell) {
      this.fellBack = true
      this.respec({ ...spec, shell: instead.id })
      if (!spec.name) this.tab.name = shellName(instead)
      void this.start()
      return
    }
    this.shell = { is: 'exited', run: null, code: -1 }
    this.say(`Could not start ${this.tab.shown}`)
  }
  private heard(id: string, what: Said) {
    if (id !== this.pty) return
    if (this.online) this.arrival.heard()
    if ('out' in what || 'screen' in what) this.stirs()
    if ('held' in what || 'refused' in what) this.stirred = Date.now()
    if ('out' in what) {
      const bytes = what.out
      if (this.online && !this.live) this.landed()
      this.through(bytes, () => {
        this.source?.seen(bytes.length)
        this.whole = true
        this.printed()
      })
      clearTimeout(this.waitingIdle)
      this.waitingIdle = setTimeout(() => void this.idle(), RESTING)
    } else if ('exit' in what) this.exitedWith(what.exit ?? -1)
    else if ('screen' in what) this.screen(what)
    else if ('size' in what) this.applied(what.size.cols, what.size.rows)
    else if ('program' in what) {
      this.front.told(what.program, what.title)
      this.named()
    } else if ('machine' in what) {
      this.machine = what.machine
      if (this.online) {
        if (what.machine === 'starting' && this.live) this.linkDown(true)
        else {
          if (what.machine !== 'starting') this.linkUp()
          this.arrival.machine(what.machine, what.reason)
        }
      }
      this.named()
    } else if ('link' in what) {
      if (what.link) this.linkUp()
      else this.linkDown(false)
    } else if ('connected' in what) {
      this.arrival.linkedNow(what.connected)
      if (what.connected && this.screened) this.landed()
      else this.live = false
    } else if ('typing' in what) this.mayType = what.typing
    else if ('writer' in what) this.writer = what.writer
    else if ('held' in what) {
      if (what.held) {
        this.live = false
        this.arrival.held(what.held)
      } else this.arrival.unheld()
    } else if ('note' in what) {
      if (this.live) this.say(what.note)
      else this.notes.push(what.note)
    } else if (this.online && (!this.live || what.gone === true)) {
      this.live = false
      this.arrival.fail(what.refused, what.gone === true)
    } else {
      this.say(what.refused)
      this.wait()
    }
  }
  private linkDown(starting: boolean) {
    this.relinking = true
    if (!this.live) {
      if (starting) this.arrival.machine('starting')
      else this.arrival.relink(true)
      return
    }
    clearTimeout(this.relinkSlow)
    this.relinkSlow = setTimeout(() => {
      if (!this.relinking || !this.live) return
      this.live = false
      this.arrival.lost()
      if (starting) this.arrival.machine('starting')
      else this.arrival.relink(true)
    }, RELINK_GRACE)
  }
  private linkUp() {
    clearTimeout(this.relinkSlow)
    this.arrival.relink(false)
    if (!this.relinking) return
    this.relinking = false
    void this.send()
  }
  private landed() {
    this.linkUp()
    this.screened = true
    this.live = true
    this.arrival.arrived()
    for (const note of this.notes.splice(0)) this.say(note)
  }
  private screen(screen: Extract<Said, { screen: string }>) {
    this.echo?.reset()
    this.term.reset()
    this.applied(screen.cols, screen.rows)
    this.retelling += 1
    this.term.write(screen.screen, () => {
      this.retelling -= 1
      this.whole = true
      this.landed()
      this.printed()
      this.fit()
      if (screen.restored) this.resumable = resumeCommand(screen.restored.program)
    })
  }
  private applied(cols: number, rows: number) {
    if (cols === this.term.cols && rows === this.term.rows) return
    this.applying = true
    try {
      this.term.resize(cols, rows)
    } finally {
      this.applying = false
    }
  }
  resume() {
    const command = this.resumable
    this.resumable = null
    if (command === null) return
    this.outgoing.push({ data: `${command}\r`, binary: false })
    this.atPrompt = false
    void this.send()
    this.focus()
  }
  private through(bytes: Uint8Array, drawn: () => void) {
    if (this.behind) {
      this.behind.push([bytes, drawn])
      return
    }
    const end = promptEnd(bytes)
    if (end < 0) {
      this.term.write(bytes, drawn)
      return
    }
    this.marks = true
    this.atPrompt = true
    this.front.prompted()
    this.named()
    if (this.underneath !== null) this.askSoon(0)
    this.behind = []
    this.term.write(bytes.subarray(0, end), () => {
      const off = tidied(this.left(), pastesItself(this.underneath ?? this.spec().shell))
      if (off) this.term.write(off)
      const waiting = this.behind ?? []
      this.behind = null
      const rest = bytes.subarray(end)
      if (rest.length) this.through(rest, drawn)
      else drawn()
      for (const [one, done] of waiting) this.through(one, done)
    })
  }
  private async idle() {
    if (this.front.worthLooking) this.askSoon(0)
    const pty = this.pty
    const source = this.source
    if (this.marks || pty === null || this.spec().shell.startsWith('wsl:') || this.remote) return
    if (!(source instanceof PtySource) || !reporting(this.left())) return
    const busy = await source.busy()
    if (busy || pty !== this.pty || !reporting(this.left())) return
    this.term.write(tidied(this.left(), true, false))
  }
  private exitedWith(code: number) {
    const { run } = this.shell
    this.shell = { is: 'exited', run: this.online ? run : null, code }
    if (this.online) {
      this.front = new Front(false)
      this.named()
      this.broke()
      this.say(`Exited with code ${code}`)
      return
    }
    this.writer = true
    this.giveBack()
    this.front = new Front(false)
    this.named()
    if (code === 0 && workspace.tabs.some((one) => one.id === this.tab.id)) {
      workspace.close(this.tab.id)
      return
    }
    this.broke()
    if (run && run.host !== null) {
      const { host, since } = run
      const lasted = Date.now() - since > CONNECTED_AFTER
      if (lasted) this.tries = 0
      if (code === 255 && (lasted || this.tries > 0)) {
        this.reconnectSoon(host)
        return
      }
      if (code !== 255 && !lasted) {
        markPlain(host)
        this.say(`${this.tab.shown} has no tmux, so this session is not persistent`)
        void this.start()
        return
      }
    }
    if (this.remote) {
      this.wait()
      return
    }
    this.say(`Exited with code ${code}`)
  }
  private reconnectSoon(host: string) {
    this.tries += 1
    if (this.tries > MOST_RETRIES) {
      this.tries = 0
      this.wait()
      return
    }
    if (this.tries === 1) this.say(`Disconnected from ${this.tab.shown}, reconnecting`)
    this.wait()
    const after = Math.min(LONGEST_RETRY, FIRST_RETRY * 2 ** (this.tries - 1))
    clearTimeout(this.retrying)
    this.retrying = setTimeout(() => {
      this.retrying = undefined
      if (!this.offline || this.pty !== null || !this.drawn) return
      remote.connected(host)
      void this.start()
    }, after)
  }
  private say(words: string) {
    this.term.write(`\r\n\x1b[2m${words}\x1b[22m\r\n`)
  }
  private typed(data: string, binary: boolean) {
    if (this.retelling > 0 && data.startsWith('\x1b')) return
    if (data !== '\r' && !data.startsWith('\x1b')) this.stirred = Date.now()
    if (this.online) {
      this.typedOnline(data, binary)
      return
    }
    if (!this.writer) return
    if (this.pty === null) {
      if (this.status && this.entered(data)) this.retry()
      return
    }
    this.outgoing.push({ data, binary })
    if (!binary) this.heardTyped(data)
    if (!binary && data.includes('\r')) this.atPrompt = false
    void this.send()
    if (binary || !data.includes('\r') || this.reachedHere) return
    this.front.entered()
    this.askSoon()
    if (KERNEL_SAYS.includes(platform())) setTimeout(() => void this.lookWhere(), AFTER_ENTER)
  }
  private typedOnline(data: string, binary: boolean) {
    if (this.offline || this.arrival.failure !== null || this.arrival.holder !== null) {
      if (this.entered(data)) this.retry()
      return
    }
    if (this.resumable !== null && data === '\r') {
      this.resume()
      return
    }
    this.resumable = null
    if (this.ended) {
      if (this.entered(data)) this.startAgain()
      return
    }
    if (!this.mayType) return
    this.echo?.typed(binary ? '' : data)
    this.outgoing.push({ data, binary })
    void this.send()
  }
  private async send() {
    if (this.sending) return
    this.sending = true
    let seen: unknown
    while (seen !== this.spawning) await (seen = this.spawning)
    while (this.outgoing.length && this.source && !this.relinking) {
      const binary = this.outgoing[0]?.binary ?? false
      let end = 1
      while (this.outgoing[end]?.binary === binary) end++
      const data = this.outgoing
        .splice(0, end)
        .map((one) => one.data)
        .join('')
      await this.source.write(data, binary)
    }
    if (!this.relinking) this.outgoing = []
    this.sending = false
  }
  private sized(cols: number, rows: number) {
    if (!this.applying && this.shell.is !== 'starting') this.source?.resize(cols, rows)
  }
  private async lookWhere() {
    const source = this.source
    if (this.pty === null || !(source instanceof PtySource)) return
    const folder = await source.where()
    const spec = this.spec()
    const next = this.whereabouts.heard('kernel', folder, spec.folder)
    if (next) this.respec({ ...spec, folder: next })
  }
  private reported(code: 7 | 9, data: string): boolean {
    if (code === 9 && !data.startsWith('9;')) return false
    if (this.remote) return true
    const spec = this.spec()
    const folder = reportedFolder(code, data, platform() === 'windows', spec.shell.startsWith('wsl:'))
    const next = this.whereabouts.heard('shell', folder, spec.folder)
    if (next) this.respec({ ...spec, folder: next })
    return true
  }
  private get inFront(): boolean {
    return this.drawn && !this.hidden && this.host.isConnected && document.hasFocus()
  }
  private clipboard(data: string): boolean {
    const text = clipboardWrite(data)
    if (text !== null && this.inFront && (!this.online || this.mayType)) void copyText(text)
    return true
  }
  private noticed(notice: Notice | null): boolean {
    if (!notice) return false
    const now = Date.now()
    if (this.inFront || now - this.lastNotice < NOTICE_EVERY) return true
    this.lastNotice = now
    const name = this.tab.running?.name ?? this.tab.shown
    notify(notice.title ?? name, notice.body, `terminal-${this.tab.id}`, () => {
      workspace.activeTabId = this.tab.id
    })
    return true
  }
  private offer(url: string) {
    clearTimeout(this.offerGoes)
    this.offered = url
    this.offerGoes = setTimeout(() => (this.offered = null), OFFERED_FOR)
  }
  openOffered() {
    const url = this.offered
    clearTimeout(this.offerGoes)
    this.offered = null
    if (url) window.open(url, '_blank', 'noopener')
    this.focus()
  }
  private pointed: string | null = null
  private pressing: string | null = null
  private spending = false
  private pressLink(event: MouseEvent) {
    this.spending = false
    const uri = this.pointed
    if (uri === null || tabAsk(event) === 'plain') return
    event.preventDefault()
    event.stopPropagation()
    this.pressing = uri
  }
  private releaseLink(event: MouseEvent) {
    const uri = this.pressing
    if (uri === null) return
    this.pressing = null
    this.spending = true
    event.preventDefault()
    event.stopPropagation()
    if (this.pointed === uri) workspace.openPage(uri, tabAsk(event), this.tab.id)
  }
  private spentLink(event: MouseEvent) {
    if (!this.spending) return
    this.spending = false
    event.preventDefault()
    event.stopPropagation()
  }
  private pressed(event: KeyboardEvent): boolean {
    if (this.hidden) return false
    if (event.type !== 'keydown') return true
    if (this.status && 'press' in this.status && shortcuts.pressed('terminal.reconnect', event)) {
      event.preventDefault()
      this.retry()
      return false
    }
    const command = commandOf(event)
    const finds = shortcuts.pressed('edit.find', event)
    const platform = shortcuts.platform
    const mine = (id: string) => shortcuts.changed(id)
    const route = routeKey(event, platform, command, finds, shells.ways, shells.asksFirst, mine)
    if (route === 'ask') {
      event.preventDefault()
      event.stopPropagation()
      const acting = actingOf(command, finds)
      const both = acting === null ? null : bothOf(acting, keysOf(event), platform)
      if (both)
        this.keyAsk = {
          ...both,
          key: shortcuts.hint(both.id) ?? '',
          label: labelOf(both.id),
          pressed: pressedOf(event),
        }
      return false
    }
    return this.go(route, event)
  }
  private go(route: Route, event: KeyboardEvent): boolean {
    if (route === 'shell' && this.remote && imageKey(event, shortcuts.platform)) {
      event.preventDefault()
      event.stopPropagation()
      void this.pictureOrKey(imageKeyTyped(event))
      return false
    }
    if (route === 'shell') {
      event.stopPropagation()
      return true
    }
    if (route === 'app' || route === 'paste' || route === 'ask') return false
    event.preventDefault()
    this.act(route)
    return false
  }
  keyAsk = $state.raw<Asking | null>(null)
  answer(way: Way | null) {
    const asked = this.keyAsk
    this.keyAsk = null
    if (!asked || way === null) {
      this.focus()
      return
    }
    shells.setWay(asked.id, way)
    const { pressed } = asked
    const stroke = {
      key: pressed.key,
      ctrlKey: pressed.ctrl,
      metaKey: false,
      altKey: pressed.alt,
      shiftKey: pressed.shift,
    }
    const route = way === 'app' ? appRoute(asked.id) : shellRoute(stroke, shortcuts.platform)
    if (route === 'app') {
      webPages().replayKey(pressed)
      return
    }
    this.focus()
    if (route === 'shell') {
      const typed = typedBy(stroke)
      if (typed !== null) this.term.input(typed, true)
    } else if (route !== 'paste' && route !== 'ask') this.act(route)
  }
  private act(route: Exclude<Route, 'shell' | 'app' | 'paste' | 'ask'>) {
    const acts: Record<typeof route, () => unknown> = {
      copy: () => this.copyChosen(),
      find: () => (this.finding = true),
      'select-all': () => this.term.selectAll(),
      clear: () => this.clear(),
      'zoom-in': () => shells.setSize(shells.size + 1),
      'zoom-out': () => shells.setSize(shells.size - 1),
      'zoom-reset': () => shells.setSize(SIZES.initial),
    }
    acts[route]()
  }
  private copyChosen() {
    const chosen = chosenText(this.term)
    if (chosen) void copyText(chosen)
  }
  private pasting(event: ClipboardEvent) {
    event.preventDefault()
    event.stopImmediatePropagation()
    const image = imageIn(event.clipboardData)
    if (image) void import('./images').then(({ pictureOf }) => this.carry([pictureOf(image)]))
    else void this.paste(event.clipboardData?.getData('text/plain') ?? '')
  }
  private async pasteFromMenu() {
    const text = await navigator.clipboard.readText().catch(() => '')
    if (text) await this.paste(text)
    else await this.pictureOrKey('')
  }
  private async pictureOrKey(key: string) {
    const { clipboardPicture } = await import('./images')
    const picture = await clipboardPicture()
    if (picture) await this.carry([picture])
    else if (key) this.term.input(key, true)
  }
  private async carry(pictures: (Picture | null)[]) {
    const source = this.source
    const some = pictures.filter((one) => one !== null)
    if (source === null || !some.length || (this.online && !this.mayType)) return
    const { carried } = await import('./images')
    const paths = await carried(source, some, this.online ? '/bin/sh' : await this.speaker())
    if (paths !== null && this.source === source) this.term.paste(paths)
    this.focus()
  }
  async paste(text: string) {
    if (!text || this.pty === null) return
    if (asksFirst(text, this.term.modes.bracketedPasteMode)) {
      const { prompt } = await import('../../ui-kit/src/api')
      const lines = linesIn(text)
      const sure = await prompt.confirm({
        title: lines === 1 ? 'Paste 1 line?' : `Paste ${lines} lines?`,
        confirmLabel: 'Paste',
      })
      this.focus()
      if (!sure) return
    }
    this.term.paste(pasted(text))
  }
  private dropped(event: DragEvent) {
    const transfer = event.dataTransfer
    if (this.pty === null || !takesDrop(transfer)) return
    event.preventDefault()
    const rows = isTreeDrag(transfer) ? dragged(transfer) : isExplorerDrag(transfer) ? outsideRows(transfer) : null
    if (rows !== null) {
      this.droppedRows(rows)
      return
    }
    const files = [...(transfer?.files ?? [])]
    const pictures = this.remote ? files.filter((file) => imageKindOf(file.type) !== null) : []
    if (pictures.length) {
      void import('./images').then(({ pictureOf }) => this.carry(pictures.map(pictureOf)))
    }
  }
  private droppedRows(paths: readonly string[]) {
    const pictures = this.remote ? paths.filter((path) => imageKindAt(path) !== null) : []
    if (pictures.length) {
      void import('./images').then(({ pictureAt }) => this.carry(pictures.map(pictureAt)))
      return
    }
    if (!this.online) void this.speak(paths)
  }
  private async speaker(): Promise<string> {
    const shell = this.spec().shell
    const host = hostIdOf(shell)
    const source = this.source
    if (host !== null && this.underneath === null) return (await remoteShell(host)) ?? shell
    if (!(source instanceof PtySource) || (await source.program()) !== 'ssh') return this.underneath ?? shell
    return host === null ? 'ssh:' : ((await remoteShell(host)) ?? shell)
  }
  private async speak(paths: readonly string[]) {
    const pty = this.pty
    if (!paths.length || pty === null) return
    const shell = await this.speaker()
    if (pty !== this.pty) return
    const { said, left } = spokenPaths(paths, shell)
    if (said) this.term.paste(said)
    if (left) busy.failed('A name this shell would misread was left out')
    this.focus()
  }
  private showMenu(event: MouseEvent) {
    const mac = shortcuts.platform === 'mac'
    const hint = (win: string, macKey: string) => showCombination(mac ? macKey : win, shortcuts.platform)
    const rows: MenuEntry[] = [
      {
        label: 'Copy',
        icon: Copy,
        hint: hint('Ctrl-Shift-c', 'Mod-c'),
        disabled: !this.term.hasSelection(),
        run: () => this.copyChosen(),
      },
      {
        label: 'Paste',
        icon: ClipboardPaste,
        hint: hint('Ctrl-Shift-v', 'Mod-v'),
        run: () => void this.pasteFromMenu(),
      },
      DIVIDER,
      { label: 'Select all', icon: SquareDashedText, run: () => this.term.selectAll() },
      { label: 'Find', icon: TextSearch, hint: shortcuts.hint('edit.find'), run: () => (this.finding = true) },
      { label: 'Clear', icon: Eraser, run: () => this.clear() },
      ...(this.detachable ? [DIVIDER, { label: 'Detach', icon: Unplug, run: () => this.detachSession() }] : []),
    ]
    menu.show(event, rows)
  }
  look(query: string, back = false) {
    this.query = query
    if (!query) {
      this.searching.clearDecorations()
      this.found = { count: 0, at: -1 }
      return
    }
    if (back) this.searching.findPrevious(query, searchOptions(false))
    else this.searching.findNext(query, searchOptions(true))
  }
  step(by: number) {
    if (!this.query) return
    if (by < 0) this.searching.findPrevious(this.query, searchOptions(false))
    else this.searching.findNext(this.query, searchOptions(false))
  }
  closeFind() {
    this.finding = false
    this.searching.clearDecorations()
    this.term.clearSelection()
    this.focus()
  }
}
function searchOptions(incremental: boolean): ISearchOptions {
  const colours = findColours()
  return {
    incremental,
    decorations: {
      matchBackground: colours.match,
      activeMatchBackground: colours.here,
      matchOverviewRuler: colours.match,
      activeMatchColorOverviewRuler: colours.here,
    },
  }
}
function placeOf(tab: Tab): Place {
  const home = (tab.note as { home?: string | null }).home ?? null
  return { space: home, key: readSpec(tab.doc)?.key ?? '' }
}
const keepsHistory = (tab: Tab) => tab.kind === 'terminal' && !isOnlineTab(tab)
const REPORTS = /^(?:[IO]|<[\d;]*[Mm]|\d+;\d+R|[?>][\d;]*c)$/
const notTyped = (data: string) => data.startsWith('\x1b[') && REPORTS.test(data.slice(2))
export async function usageOfTab(tab: Tab): Promise<Usage | null> {
  return (await sessions.get(tab.id)?.usage()) ?? null
}
export async function goTo(tabId: string, folder: string): Promise<boolean> {
  return (await sessions.get(tabId)?.goTo(folder)) ?? false
}
export function screenOf(tab: { readonly id: string }): { text: string; cols: number } | null {
  return sessions.get(tab.id)?.screenNow() ?? null
}
let unpainted: (() => void) | null = null
export function sessionOf(tab: Tab): Session {
  let one = sessions.get(tab.id)
  if (!one) {
    sessions.set(tab.id, (one = new Session(tab)))
    const owed = unpainted
    unpainted = null
    owed?.()
  }
  return one
}
const DECLARES = /--[\w-]+\s*:/
const UNTHEMED = /^--(overview-|wallpaper-|glass-|flight-|keyboard$|zoom$)/
const declares = (node: Node) => node.nodeName === 'STYLE' && DECLARES.test(node.textContent ?? '')
function tokens(style: string | null): Record<string, string> {
  return Object.fromEntries(
    [...(style ?? '').matchAll(/(?:^|;)\s*(--[\w-]+)\s*:([^;]*)/g)].map(([, name = '', value = '']) => [
      name,
      value.trim(),
    ]),
  )
}
function themeWritten(was: string | null, now: string | null): boolean {
  const before = tokens(was)
  const after = tokens(now)
  return [...Object.keys(before), ...Object.keys(after)].some(
    (name) => !UNTHEMED.test(name) && before[name] !== after[name],
  )
}
const restyled = (records: readonly MutationRecord[]): boolean =>
  records.some((one) => {
    const target = one.target
    if (one.type === 'attributes') {
      const now = (target as Element).getAttribute(one.attributeName ?? '')
      if (now === one.oldValue) return false
      return one.attributeName !== 'style' || themeWritten(one.oldValue, now)
    }
    if (one.type === 'characterData')
      return (
        target.parentNode?.nodeName === 'STYLE' &&
        (DECLARES.test(one.oldValue ?? '') || DECLARES.test(target.textContent ?? ''))
      )
    if (target.nodeName === 'STYLE')
      return declares(target) || [...one.removedNodes].some((node) => DECLARES.test(node.textContent ?? ''))
    return [...one.addedNodes, ...one.removedNodes].some(declares)
  })
export type { Session }
function watch() {
  $effect.root(() => {
    $effect(() => {
      const open = new Set([...workspace.tabs, ...workspace.tucked].map((tab) => tab.id))
      untrack(() => {
        for (const [id, one] of sessions) {
          if (open.has(id)) continue
          sessions.delete(id)
          one.end()
        }
        keepReopened(() => [...workspace.tabs, ...workspace.tucked].filter(keepsHistory).map(placeOf))
      })
    })
    $effect(() => {
      const pixels = shells.size
      untrack(() => {
        for (const one of sessions.values()) one.size(pixels)
      })
    })
  })
  let frame = 0
  let painted = ''
  const repaint = (themed = shells.themed) => {
    if (!sessions.size) {
      unpainted = () => repaint(themed)
      return
    }
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      const theme = laid(terminalTheme(document.documentElement, !themed))
      const family = monospace()
      const contrast = terminalContrast()
      const now = JSON.stringify([theme, family, contrast])
      if (now === painted) return
      painted = now
      for (const one of sessions.values()) one.repaint(theme, family, contrast)
    })
  }
  let themedWas = shells.themed
  $effect.root(() => {
    $effect(() => {
      const themed = shells.themed
      if (themed === themedWas) return
      themedWas = themed
      untrack(() => repaint(themed))
    })
  })
  const page = new MutationObserver((records) => {
    if (restyled(records)) repaint()
  })
  page.observe(document.documentElement, {
    attributes: true,
    attributeOldValue: true,
    attributeFilter: ['data-theme', 'style', 'class'],
  })
  page.observe(document.head, { childList: true, subtree: true, characterData: true, characterDataOldValue: true })
  owes('work', () => eachAlone(sessions.values(), (one) => one.remember()))
  moveLegacy(workspace.tabs.filter(keepsHistory).map(placeOf))
}
watch()
function laid(theme: ITheme): ITheme {
  chrome.terminal = terminalGround(theme)
  return theme
}
function takesDrop(transfer: DataTransfer | null): boolean {
  return isTreeDrag(transfer) || isExplorerDrag(transfer) || isFileDrop(transfer)
}

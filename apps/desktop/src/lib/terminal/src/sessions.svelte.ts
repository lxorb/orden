import { onceLoaded, unawaited, pressLoaded } from '@orden/contracts'
import type { Usage } from '@orden/online/load'
import { FitAddon } from '@xterm/addon-fit'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import Unplug from 'lucide/dist/esm/icons/unplug.mjs'
import { untrack } from 'svelte'
import { copyText } from '../../ui-controls/src/api'
import { DIVIDER, frontTakes } from '../../ui-kit/src/api'
import {
  identifier,
  invoke,
  localDate,
  platform,
  quietly,
  retrying,
  samePath,
  systemFacts,
  waited,
  whenQuiet,
} from '../../platform/src/api'
import { notify } from '../../notify/src/api'
import { eachAlone, owes } from '../../parting/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import type { Tab } from '../../documents/src/api'
import { workspace, tabAsk } from '../../workspace/src/api'
import { isMadeName, isOnlineTab, termName } from '../../online-terms/src/api'
import { remote } from './remote/hosts.svelte'
import { madeNow, plainHosts } from './remote/open'
import { Arrival, CONNECTING, type Status } from './online/arrival.svelte'
import { LocalEcho } from './online/echo-view'
import { marks } from './online/marks.svelte'
import { resumeCommand } from './online/resume'
import { Acting } from './acting.svelte'
import { endLeft, held, holds } from './ending'
import { Finding } from './finding.svelte'
import { Foreground, type Fronted } from './foreground'
import { Handing, type Taker } from './handing'
import { dim, type History, historyOf, type Place, restoredAbove, restoredLine } from './history'
import { placeOf } from './leaving.svelte'
import { linkPresses } from './link-press'
import { AddressLinks } from './links'
import { monospace } from './look'
import { type Left, pastesItself, promptEnd, reporting, tidied } from './modes'
import { terminalName } from './naming'
import { type Look, lookNow } from './painting.svelte'
import { cdLine } from './paste'
import { Recording } from './recording'
import { type Allowed, type Run, sessions, type Shell } from './running'
import { shellName, shells } from './shells.svelte'
import { clipboardWrite, type Notice, osc777Notice, osc9Notice } from './signals'
import { PtySource, type Said, type Source } from './source'
import { folderAsked, hostIdOf, readSpec, reportedFolder, type Spec, writeSpec } from './spec'
import { type Takes, Typing } from './typing'
import { Whereabouts } from './whereabouts'

const onlineOpening = onceLoaded(() => import('./online/open'))
const SCROLLBACK = 5000
const RESTING = 300
const AT_REST = 100
const UNANSWERED = 1000
const ANSWERED = 100
const ANSWERING = 300
const KERNEL_SAYS = ['linux', 'macos']
const AFTER_ENTER = 500
const NOTICE_EVERY = 4000
const OFFERED_FOR = 60_000
const TMUX_HERE = 7770
const RETRY_WAITS = { first: 1000, most: 15_000 }
const MOST_RETRIES = 40
const STEADY = 10_000
const ENDED_BY_WINDOWS = 0xc0000000
const STILL_TYPING = 1000
const STARTING = 20_000
const ANEW = '\x1bc'
function windowsPty(): { backend: 'conpty'; buildNumber: number } | undefined {
  if (platform() !== 'windows') return undefined
  const build = Number(systemFacts().version?.split('.')[2])
  return { backend: 'conpty', buildNumber: Number.isFinite(build) ? build : 22000 }
}
async function typeReady(): Promise<void> {
  await Promise.race([document.fonts.load(`${shells.size}px ${monospace()}`).catch(quietly), waited(1000)])
}
class Session implements Fronted, Taker {
  readonly host = document.createElement('div')
  readonly term: Terminal
  readonly online: boolean
  readonly arrival = new Arrival()
  readonly finding: Finding
  readonly acting: Acting
  private readonly handing: Handing
  private readonly record: Recording
  private readonly fore = new Foreground(this)
  private readonly typing = new Typing(this)
  private readonly echo: LocalEcho | null
  private readonly fitting = new FitAddon()
  private readonly whereabouts = new Whereabouts()
  private shell = $state.raw<Shell>({ is: 'idle', run: null })
  private onlineKey = ''
  private readonly notes: string[] = []
  private mayType = $state(true)
  private stillHeld = false
  private tmux = false
  private tries = 0
  private readonly retrying = retrying(() => this.tryAgain(), { waits: RETRY_WAITS })
  private readonly steady = whenQuiet(() => this.joined(), STEADY)
  resumable = $state<string | null>(null)
  offered = $state<string | null>(null)
  private readonly offerGoes = whenQuiet(() => (this.offered = null), OFFERED_FOR)
  private lastNotice = -Infinity
  private started = 0
  private opened = false
  private stirred = -Infinity
  spawning: Promise<unknown> = Promise.resolve()
  private drawn = false
  private measuredNow: () => void = () => undefined
  private readonly measured = new Promise<void>((go) => (this.measuredNow = go))
  private coming: Promise<History | null> | null = null
  private replaying = false
  private behind: (() => void)[] | null = null
  private readonly waitingIdle = whenQuiet(() => void this.idle(), RESTING)
  private readonly unwatch: () => void
  private box = ''
  private boxed = ''
  private hidden = false
  private readonly resting = whenQuiet(() => this.ask(), AT_REST)
  private flight: { cols: number; rows: number; box: string } | null = null
  private readonly asked = whenQuiet(() => this.sized(), UNANSWERED)
  private readonly settling = whenQuiet(() => this.term.write('', () => this.sized()), ANSWERED, ANSWERING)
  private readonly watching = new ResizeObserver((seen) => {
    const { width = 0, height = 0 } = seen.at(-1)?.contentRect ?? {}
    const before = this.box
    this.box = width && height ? `${Math.round(width)}x${Math.round(height)}` : ''
    if (!this.box || this.box === this.boxed) return
    if (before) this.resting()
    else this.reshape()
  })
  writer = $state(true)
  get pty(): string | null {
    return this.shell.run?.id ?? null
  }
  get source(): Source | null {
    return this.shell.run?.source ?? null
  }
  get local(): PtySource | null {
    return this.source instanceof PtySource ? this.source : null
  }
  get carrier(): Source | null {
    return this.online && !this.mayType ? null : this.source
  }
  private get closed(): boolean {
    return this.shell.is === 'closed'
  }
  get live(): boolean {
    return !this.online || this.arrival.here
  }
  get takes(): Takes {
    if (!this.online) return 'now'
    return this.ended ? 'never' : this.arrival.takes
  }
  get offline(): boolean {
    return this.shell.is === 'away'
  }
  get ended(): boolean {
    return this.shell.is === 'exited'
  }
  get finished(): boolean {
    return this.ended || this.arrival.gone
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
    return 'joining' in this.shell && this.shell.joining ? CONNECTING : null
  }
  constructor(readonly tab: Tab) {
    this.online = isOnlineTab(tab)
    this.host.className = 'orden-terminal'
    const conpty = windowsPty()
    const pointed = linkPresses(this.host, (uri, event) => workspace.openPage(uri, tabAsk(event), tab.id))
    const term = new Terminal({
      allowProposedApi: true,
      scrollback: SCROLLBACK,
      ...lookNow(),
      lineHeight: 1.15,
      cursorStyle: 'bar',
      cursorWidth: 2,
      cursorInactiveStyle: 'outline',
      rightClickSelectsWord: false,
      linkHandler: { activate: () => undefined, hover: (_event, uri) => pointed(uri), leave: () => pointed(null) },
      ...(conpty ? { windowsPty: conpty } : {}),
    })
    this.term = term
    this.echo = this.online
      ? new LocalEcho(
          term,
          () => this.live && this.mayType && this.fore.front.program === null && !this.ended && this.resumable === null,
        )
      : null
    term.loadAddon(this.fitting)
    term.loadAddon(new Unicode11Addon())
    term.unicode.activeVersion = '11'
    this.finding = new Finding(term)
    this.record = new Recording(term, () => this.place())
    this.handing = new Handing(this)
    this.acting = new Acting(
      term,
      {
        paste: () => this.handing.fromClipboard(),
        find: () => (this.finding.shown = {}),
        clear: () => this.clear(),
      },
      (key) => {
        if (this.remote) void this.handing.pictureOrKey(key)
        return this.remote
      },
    )
    term.registerLinkProvider(new AddressLinks(term, pointed))
    const pressed = (binary: boolean) => (data: string) => {
      if (!this.record.retold || !data.startsWith('\x1b')) this.typed(data, binary)
    }
    term.onData(pressed(false))
    term.onBinary(pressed(true))
    term.attachCustomKeyEventHandler((event) => this.pressed(event))
    term.parser.registerOscHandler(7, (data) => this.reported(7, data))
    term.parser.registerOscHandler(9, (data) =>
      data.startsWith('9;') ? this.reported(9, data) : this.noticed(osc9Notice(data)),
    )
    term.parser.registerOscHandler(777, (data) => this.noticed(osc777Notice(data)))
    term.parser.registerOscHandler(52, (data) => this.clipboard(data))
    term.parser.registerOscHandler(TMUX_HERE, () => {
      this.tmux = true
      const { key } = this.spec()
      madeNow.delete(key)
      if (!this.online && this.fore.reachedHere) this.answered(key)
      this.steady()
      return true
    })
    term.onBell(() => this.noticed({ title: null, body: '' }))
    term.onTitleChange((title) => {
      if (this.online) return
      this.fore.titled(title)
      this.named()
    })
    this.host.addEventListener('mouseup', () => this.acting.copy())
    this.host.addEventListener(
      'mousedown',
      (event) => {
        if (event.button === 2) event.stopPropagation()
      },
      true,
    )
    this.host.addEventListener(
      'contextmenu',
      (event) => {
        event.stopPropagation()
        const detach = { label: 'Detach', icon: Unplug, run: () => this.detachSession() }
        this.acting.show(event, this.detachable ? [DIVIDER, detach] : [])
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
  named(spec = this.spec(), shell = this.tab.name) {
    const { title, program } = this.fore.front
    const host = hostIdOf(spec.shell)
    if (this.online) {
      const file = termName(shell)
      this.running(isMadeName(file) ? terminalName({ title, program, shell: file, folder: null }) : file, program)
    } else if (host !== null) {
      const about = remote.byId(host)
      this.running(spec.name ? null : (about?.name ?? shell), null, host, about?.colour ?? null)
    } else this.running(spec.name ? null : terminalName({ title, program, shell, folder: spec.folder }), program)
  }
  private running(
    name: string | null,
    program: string | null,
    host: string | null = null,
    colour: string | null = null,
  ) {
    const now = this.tab.running
    const same = now?.name === name && now.program === program && now.host === host && now.colour === colour
    if (!same) this.tab.running = { name, program, host, colour }
  }
  async goTo(folder: string): Promise<boolean> {
    const { local } = this
    const { shell, folder: last } = this.spec()
    const line = cdLine(folder, shell)
    if (this.remote || this.fore.wsl || local === null || line === null) return false
    if (!this.typing.free() || this.left().alternate) return false
    const here = (await local.where()) ?? last
    if (here !== null && samePath(here, folder)) return false
    if ((await local.busy()) || local !== this.local || !this.typing.free()) return false
    this.typing.push(`${line}\r`)
    return true
  }
  get remote(): boolean {
    return this.online || hostIdOf(this.spec().shell) !== null
  }
  speaker(): Promise<string> {
    return this.online ? Promise.resolve('/bin/sh') : this.fore.speaker()
  }
  spec(): Spec {
    return (
      readSpec(this.tab.doc) ?? {
        shell: shells.chosen?.id ?? '',
        folder: folderAsked(this.tab.doc),
        key: '',
        name: null,
      }
    )
  }
  respec(spec: Spec) {
    this.tab.note.replace(writeSpec(spec), false)
    workspace.scheduleSession()
  }
  private answered(key?: string) {
    const spec = this.spec()
    if (spec.answered !== key) this.respec({ ...spec, answered: key })
  }
  private place(): Place {
    return this.online ? { space: null, key: this.onlineKey } : placeOf(this.tab)
  }
  async attach(place: HTMLElement, focused: boolean): Promise<void> {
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
    if (focused) this.cameFront()
  }
  private async lastScreen(): Promise<History | null> {
    if (this.online) {
      const { cacheKey } = await import('./online/source')
      this.onlineKey = await cacheKey(this.tab.doc, this.tab.path)
      return this.onlineKey && shells.restoring ? historyOf(this.place()) : null
    }
    if (!readSpec(this.tab.doc)) await shells.ask()
    const spec = this.spec()
    if (!spec.key || this.twin(spec.key)) {
      const key = identifier()
      if (this.remote) madeNow.add(key)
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
    this.replaying = history !== null
    const fitted = () => {
      this.record.begins(history !== null || !this.stillHeld)
      this.replaying = false
      this.fit()
    }
    if (!history) {
      fitted()
      this.begin()
      return
    }
    const { cols, rows, text, at } = history
    if (cols >= 2 && cols <= 1000 && rows >= 1 && rows <= 500) this.term.resize(cols, rows)
    this.term.write(text, () => {
      const off = tidied(this.left(), false)
      fitted()
      if (this.online) {
        this.begin()
        return
      }
      const words = `Restored ${localDate(at, { dateStyle: 'medium', timeStyle: 'short' })}`
      const under = platform() === 'windows' ? restoredAbove(words, this.term.rows) : restoredLine(words)
      this.term.write(off + under, () => this.begin())
    })
  }
  private begin() {
    if (!this.online && this.remote && !madeNow.has(this.spec().key) && !this.stillHeld) this.wait()
    else void this.start()
  }
  private wait() {
    this.shell = { is: 'away', run: this.shell.run }
  }
  reconnect() {
    if (!this.drawn || (!this.online && this.pty !== null)) return
    if (this.online) this.source?.leave()
    else this.term.write(`${tidied(this.left(), false)}\r\n`)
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
    if (this.ended && this.live) {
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
    void pressLoaded(onlineOpening).then(async ({ openOnline }) => {
      if (await openOnline(true)) workspace.close(this.tab.id, false)
    })
  }
  private left(): Left {
    return { modes: this.term.modes, alternate: this.term.buffer.active.type === 'alternate' }
  }
  agentBlocked(): { why: string; lasting: boolean } | null {
    if (!this.online) {
      if (!this.current) return { why: 'its shell is not running', lasting: this.closed }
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
    if (this.offline || !this.live || this.takes === 'later') {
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
        signal.removeEventListener('abort', done)
        stop()
        go()
      }
      signal.addEventListener('abort', done)
      void waited(signal.aborted ? 0 : patience).then(done)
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
    this.resumable = null
    this.typed(data, false)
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
  private cameFront() {
    frontTakes({ focus: () => untrack(() => this.focus()) })
  }
  show(on: boolean, focused: boolean) {
    this.hidden = !on
    if (on && focused) this.cameFront()
    else if (!on && this.host.contains(document.activeElement)) requestAnimationFrame(() => this.letGo())
  }
  private letGo() {
    const at = document.activeElement
    if (this.hidden && at instanceof HTMLElement && this.host.contains(at)) at.blur()
  }
  private room(): { cols: number; rows: number } | null {
    if (!this.drawn || this.replaying || !this.host.isConnected) return null
    const size = this.fitting.proposeDimensions()
    return !size || Number.isNaN(size.cols) || Number.isNaN(size.rows) ? null : size
  }
  fit(): boolean {
    if (!this.room()) return false
    this.land()
    this.fitting.fit()
    this.measuredNow()
    this.tellSize()
    return true
  }
  private tellSize() {
    if (this.shell.is !== 'starting') this.source?.resize(this.term.cols, this.term.rows)
  }
  private reshape() {
    if (this.fit()) this.boxed = this.box
  }
  private ask() {
    if (this.flight) return
    const size = this.runningPty === undefined ? null : this.room()
    if (!size || (size.cols === this.term.cols && size.rows === this.term.rows)) {
      this.reshape()
      return
    }
    this.flight = { ...size, box: this.box }
    this.source?.resize(size.cols, size.rows)
    this.asked()
  }
  private answering() {
    if (!this.flight) return
    this.asked.cancel()
    this.term.hold(true)
    this.take(this.flight)
    this.settling()
  }
  private take({ cols, rows, box }: { cols: number; rows: number; box: string }) {
    this.term.resize(cols, rows)
    this.boxed = box
  }
  private sized() {
    if (this.flight) this.take(this.flight)
    this.land()
    if (this.box && this.box !== this.boxed) this.resting()
  }
  private land() {
    this.flight = null
    this.asked.cancel()
    this.settling.cancel()
    this.term.hold(false)
  }
  repaint(look: Look) {
    const { options } = this.term
    const { theme, ...rest } = look
    const grid = options.fontSize !== look.fontSize || options.fontFamily !== look.fontFamily
    Object.assign(options, JSON.stringify(options.theme) === JSON.stringify(theme) ? rest : look)
    if (grid) this.fit()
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
    if (this.detachable) workspace.close(this.tab.id)
  }
  end(may: Allowed | null) {
    this.retrying.rest()
    this.steady.cancel()
    this.waitingIdle.cancel()
    this.resting.cancel()
    this.asked.cancel()
    this.settling.cancel()
    this.offerGoes.cancel()
    this.unwatch()
    if (this.online) this.remember()
    else this.record.close()
    if (may && !this.online && !this.ended) void endLeft(this.spec(), may, this.local)
    else this.source?.leave()
    this.shell = { is: 'closed', run: null }
    this.arrival.stop()
    marks.delete(this.tab.id)
    this.watching.disconnect()
    this.echo?.dispose()
    this.term.dispose()
    this.host.remove()
  }
  remember() {
    this.record.keep()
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
  private clear() {
    this.term.write('', () => {
      if (this.closed) return
      this.term.clear()
      this.printed()
      this.remember()
    })
  }
  private printed() {
    if (!this.closed) this.record.printed()
  }
  private async start(): Promise<void> {
    if (this.closed) return
    this.fore.began()
    this.started += 1
    const id = `${this.tab.id}-${this.started}`
    this.writer = true
    this.tmux = this.stillHeld
    this.stillHeld = false
    const run: Run = { id, source: null, host: null }
    this.shell = { is: 'starting', joining: this.offline && !this.online, run }
    if (this.online) this.arrival.begin()
    this.typing.prompted(false)
    this.named()
    this.spawning = this.spawn(run).catch((error: unknown) => {
      quietly(error)
      return this.pty === id ? this.failed() : undefined
    })
    await this.spawning
  }
  private async spawn(run: Run): Promise<void> {
    const { id } = run
    const away = hostIdOf(this.spec().shell) !== null
    if (away) await remote.refresh()
    const made = this.online ? { source: await this.onlineSource(), host: null } : this.ptySource(id, this.spec())
    if (this.shell.is !== 'starting' || this.pty !== id) return
    this.shell = { ...this.shell, run: { ...run, ...made } }
    await this.measured
    if (this.pty !== id) return
    this.fit()
    const { cols, rows } = this.term
    await made.source.start(cols, rows, (what) => this.heard(id, what))
    if (away) unawaited(remote.refresh())
    if (this.pty !== id) return
    if (this.shell.is === 'starting') this.shell = { ...this.shell, is: 'running' }
    this.tellSize()
  }
  private async onlineSource(): Promise<Source> {
    const { onlineSource } = await import('./online/source')
    return onlineSource(
      () => this.tab.path,
      () => this.tab.doc,
      {
        tab: () => this.tab.id,
        front: () => this.inFront && workspace.activeTabId === this.tab.id,
        offer: (url) => {
          this.offered = url
          this.offerGoes()
        },
      },
    )
  }
  private ptySource(id: string, spec: Spec): Pick<Run, 'host'> & { source: Source } {
    const { shell, folder, key, name, answered } = spec
    const at = hostIdOf(shell)
    const host = at !== null && holds(at) ? at : null
    const far = host === null ? 'plain' : answered ? 'attach' : 'make'
    const now = () => hostIdOf(this.spec().shell)
    return { host, source: new PtySource(id, shell, folder, key || id, far, name, now) }
  }
  private stirs() {
    const now = this.shell
    if (now.is === 'exited' && now.run) this.shell = { is: 'running', joining: false, run: now.run }
    else if ('joining' in now && now.joining) this.shell = { ...now, joining: false }
  }
  private async failed() {
    const failed: Shell = { is: 'idle', run: null }
    const tried = this.local?.shell
    this.shell = failed
    this.broke()
    const kept = this.remote || (await held(this.spec().key))
    if (this.shell !== failed) return
    if (kept) {
      this.say(`Could not connect to ${this.tab.shown}`)
      this.wait()
      return
    }
    await shells.ask()
    if (this.shell !== failed) return
    const spec = this.spec()
    const instead = shells.chosen
    if (instead && instead.id !== tried) {
      this.respec({ ...spec, shell: instead.id })
      if (!spec.name) this.tab.name = shellName(instead)
      unawaited(this.start())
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
      this.term.write('', () => this.answering())
      this.through(bytes, () => {
        this.source?.seen(bytes.length)
        if (!this.closed) this.record.heard()
      })
      this.waitingIdle()
    } else if ('exit' in what) this.exitedWith(what.exit ?? -1)
    else if ('screen' in what) this.screen(what)
    else if ('size' in what) this.applied(what.size.cols, what.size.rows)
    else if ('program' in what) {
      this.fore.front.told(what.program, what.title)
      this.named()
    } else if ('machine' in what) {
      marks.set(this.tab.id, what.machine)
      this.arrival.machine(what.machine, what.reason)
      this.settled()
    } else if ('link' in what) {
      this.arrival.relink(what.link ? 'up' : 'down')
      this.settled()
    } else if ('connected' in what) this.arrival.linkedNow(what.connected)
    else if ('typing' in what) this.mayType = what.typing
    else if ('writer' in what) this.writer = what.writer
    else if ('held' in what) {
      if (what.held) this.arrival.held(what.held)
      else this.arrival.unheld()
      this.settled()
    } else if ('note' in what) {
      if (this.live) this.say(what.note)
      else this.notes.push(what.note)
    } else if (this.online && (!this.live || what.gone === true)) {
      this.arrival.fail(what.refused, what.gone === true)
    } else {
      this.say(what.refused)
      this.wait()
    }
  }
  private landed() {
    this.arrival.arrived()
    this.settled()
  }
  private settled() {
    if (this.live) for (const note of this.notes.splice(0)) this.say(note)
    void this.typing.send()
  }
  private screen(screen: Extract<Said, { screen: string }>) {
    if (this.behind) {
      this.behind.push(() => this.screen(screen))
      return
    }
    this.echo?.reset()
    this.applied(screen.cols, screen.rows)
    this.record.retell(`${ANEW}${screen.screen}`, () => {
      this.landed()
      this.printed()
      this.fit()
      if (screen.restored) this.resumable = resumeCommand(screen.restored.program)
    })
  }
  private applied(cols: number, rows: number) {
    if (cols !== this.term.cols || rows !== this.term.rows) this.term.resize(cols, rows)
  }
  resume() {
    const command = this.resumable
    this.resumable = null
    if (command === null) return
    this.typing.push(`${command}\r`)
    this.focus()
  }
  private through(bytes: Uint8Array, drawn: () => void) {
    if (this.behind) {
      this.behind.push(() => this.through(bytes, drawn))
      return
    }
    const end = promptEnd(bytes)
    if (end < 0) {
      this.term.write(bytes, drawn)
      return
    }
    this.typing.prompted(true)
    this.fore.prompted()
    this.named()
    this.behind = []
    this.term.write(bytes.subarray(0, end), () => {
      const { via, shell } = this.spec()
      const off = tidied(this.left(), pastesItself(via ?? shell))
      if (off) this.term.write(off)
      const waiting = this.behind ?? []
      this.behind = null
      const rest = bytes.subarray(end)
      if (rest.length) this.through(rest, drawn)
      else drawn()
      for (const next of waiting) next()
    })
  }
  private async idle() {
    this.fore.idle()
    const { local } = this
    if (this.fore.marks || local === null || this.fore.wsl || this.remote || !reporting(this.left())) return
    if ((await local.busy()) || local !== this.local || !reporting(this.left())) return
    this.term.write(tidied(this.left(), true, false))
  }
  private exitedWith(code: number) {
    const { run } = this.shell
    this.shell = { is: 'exited', run: this.online ? run : null, code }
    this.fore.left()
    this.named()
    if (!this.online) {
      this.writer = true
      if (code === 0 && workspace.tabs.some((one) => one.id === this.tab.id)) {
        this.answered()
        workspace.close(this.tab.id)
        return
      }
    }
    this.broke()
    if (this.remote && !this.online) this.wait()
    else this.say(`Exited with code ${code}`)
    const host = run?.host ?? null
    if (host !== null) this.term.write('', () => this.parted(host, code))
  }
  private parted(host: string, code: number) {
    if (!this.offline) return
    this.steady.cancel()
    if (code === 255) {
      if (this.tmux || this.tries > 0) this.reconnectSoon()
      return
    }
    if (code <= 0 || code >= ENDED_BY_WINDOWS) return
    if (this.tmux || this.spec().answered) {
      this.answered()
      this.shell = { is: 'exited', run: null, code }
      this.say(`Exited with code ${code}`)
    } else {
      plainHosts.add(host)
      this.say(`${this.tab.shown} has no tmux, so this session is not persistent`)
      void this.start()
    }
  }
  private reconnectSoon() {
    this.tries += 1
    if (this.tries === 1) this.say(`Disconnected from ${this.tab.shown}, reconnecting`)
    if (this.tries > MOST_RETRIES) this.joined()
    else this.retrying.again()
  }
  private joined() {
    this.tries = 0
    this.retrying.rest()
  }
  private tryAgain() {
    if (this.offline && this.pty === null && this.drawn) void this.start()
  }
  private say(words: string) {
    this.term.write(`\r\n${dim(words)}`)
  }
  private typed(data: string, binary: boolean) {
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
    this.typing.push(data, binary)
    if (binary || !data.includes('\r') || this.fore.reachedHere) return
    this.fore.entered()
    if (KERNEL_SAYS.includes(platform())) void waited(AFTER_ENTER).then(() => this.lookWhere())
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
    this.echo?.typed(binary ? '' : data)
    this.typing.push(data, binary)
  }
  private async lookWhere() {
    const folder = await this.local?.where()
    if (folder) this.moved('kernel', folder)
  }
  private reported(code: 7 | 9, data: string): boolean {
    if (!this.remote) this.moved('shell', reportedFolder(code, data, platform() === 'windows', this.fore.wsl))
    return true
  }
  private moved(by: 'shell' | 'kernel', to: string | null) {
    const spec = this.spec()
    const folder = this.whereabouts.heard(by, to, spec.folder)
    if (folder) this.respec({ ...spec, folder })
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
    notify(notice.title ?? name, notice.body, `terminal-${this.tab.id}`, { to: 'tab', tab: this.tab.id })
    return true
  }
  openOffered() {
    const url = this.offered
    this.offerGoes.cancel()
    this.offered = null
    if (url) window.open(url, '_blank', 'noopener')
    this.focus()
  }
  private pressed(event: KeyboardEvent): boolean {
    if (this.hidden) return false
    if (event.type !== 'keydown') return true
    if (!this.status || !('press' in this.status) || !shortcuts.pressed('terminal.reconnect', event))
      return this.acting.pressed(event)
    event.preventDefault()
    this.retry()
    return false
  }
}
export type { Session }
export async function usageOfTab(tab: Tab): Promise<Usage | null> {
  return (await sessions.get(tab.id)?.usage()) ?? null
}
export async function typeInto(tab: Tab, line: string): Promise<boolean> {
  if (!workspace.tabs.some((one) => one.id === tab.id)) return false
  const session = sessionOf(tab)
  await session.ready(STARTING, new AbortController().signal)
  const id = session.agentBlocked() ? undefined : session.runningPty
  if (id === undefined) return false
  return (await invoke('pty_write', { id, data: line, binary: false }).then(() => true, quietly)) ?? false
}
export async function goTo(tabId: string, folder: string): Promise<boolean> {
  return (await sessions.get(tabId)?.goTo(folder)) ?? false
}
export function screenOf(tab: { readonly id: string }): { text: string; cols: number } | null {
  return sessions.get(tab.id)?.screenNow() ?? null
}
export function sessionOf(tab: Tab): Session {
  let one = sessions.get(tab.id)
  if (!one) sessions.set(tab.id, (one = new Session(tab)))
  return one
}
owes('work', () => eachAlone(sessions.values(), (one) => one.remember()))

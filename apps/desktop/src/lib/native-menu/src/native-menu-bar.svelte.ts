import type { CheckMenuItem, Menu, MenuItem as TauriMenuItem, PredefinedMenuItem, Submenu } from '@tauri-apps/api/menu'
import { takeKeyboard, invoke, livingWindows, whenQuiet, idle, onceAFrame } from '../../platform/src/api'
import { held } from '../../ui-kit/src/api'
import {
  changesBetween,
  describeMenuBar,
  flatten,
  type KeyboardAt,
  keyRuns,
  keystrokeOf,
  LET_PASS_WITHIN,
  letPass,
  type MenuBar as Described,
  type NativeEntry,
  type NativeItem,
  type NativeSubmenu,
  type Plan,
  type SeenKey,
  type StandIn,
  type StandInWay,
  standInWay,
} from './native-menu'
import { type AppContext, BY_ID, shortcuts, SHORTCUTS } from '../../shortcuts/src/api'
import { rowOf } from '../../commands/src/api'
import { appMenuRows } from './api'

const SETTLE = 60
type Native = TauriMenuItem | CheckMenuItem | PredefinedMenuItem | Submenu
type Built = Map<string, Native>
const menus = held(async () => ({ default: await import('@tauri-apps/api/menu') }))
async function close(objects: Iterable<{ close(): Promise<void> }>): Promise<void> {
  await Promise.all([...objects].map((one) => one.close().catch(() => undefined)))
}
export function menuKey(command: string, writing: boolean): string | null {
  const id = shortcuts.shownAt(command)
  const others = SHORTCUTS.some(
    (one) =>
      one.shares && (writing ? one.id : one.shares) === id && shortcuts.keyFor(one.id) === shortcuts.keyFor(one.shares),
  )
  return others ? null : shortcuts.keyFor(id)
}
type AppMenu = Awaited<ReturnType<typeof appMenuRows>>
function describeNow(appMenu: AppMenu, context: AppContext, prefix: string): Described {
  const writing = !!context.view && !context.view.state.readOnly
  return describeMenuBar({
    prefix,
    groups: appMenu(context),
    settings: rowOf('app.settings', context),
    windowRows: [rowOf('app.next-note', context), rowOf('app.previous-note', context)],
    keyFor: (command) => menuKey(command, writing),
    isWindowCommand: (command) => BY_ID.get(command)?.scope === 'app' || command.startsWith('web.'),
  })
}
export function followDescribed(
  appMenu: AppMenu,
  context: () => AppContext,
  changed: (described: Described, now: AppContext) => void,
  prefix = '',
): () => void {
  return $effect.root(() => {
    $effect(() => {
      const now = context()
      changed(describeNow(appMenu, now, prefix), now)
    })
  })
}
class MenuBar {
  private described: Described | null = null
  private context: AppContext | null = null
  private prefix = ''
  private menu: Menu | null = null
  private told: Native | null = null
  private byId: Built = new Map()
  private shown: NativeEntry[] = []
  private live = new Map<string, NativeItem>()
  private runs = new Map<string, () => void>()
  private front = false
  private passing: Promise<void> = Promise.resolve()
  private seen: SeenKey | null = null
  private forgetting: ReturnType<typeof setTimeout> | undefined
  private readonly painted = onceAFrame(() => void idle().then(() => this.pass()))
  private readonly soon = whenQuiet(() => this.painted(), SETTLE)
  async follow(context: () => AppContext): Promise<void> {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    const own = getCurrentWindow()
    this.prefix = `${own.label}/`
    this.front = await own.isFocused()
    window.addEventListener(
      'keydown',
      (event) => {
        if (!event.isTrusted) return
        this.seen = event
        clearTimeout(this.forgetting)
        this.forgetting = setTimeout(() => (this.seen = null), LET_PASS_WITHIN)
      },
      true,
    )
    await own.onFocusChanged(({ payload }) => {
      this.front = payload
      if (payload) this.pass(true)
    })
    const changed = (described: Described, now: AppContext) => {
      this.described = described
      this.context = now
      this.soon()
    }
    followDescribed(await appMenuRows(), context, changed, this.prefix)
  }
  private pass(raise = false): void {
    this.passing = this.passing.then(() => this.catchUp(raise)).catch(() => undefined)
  }
  private async catchUp(raise: boolean): Promise<void> {
    const described = this.described
    if (!described) return
    const { entries, runs } = described
    this.runs = runs
    this.live = new Map(flatten(entries).flatMap((one) => (one.kind === 'item' ? [[one.id, one]] : [])))
    const fresh = raise && this.told !== null && (await livingWindows()).length > 1
    const plan = this.menu && !fresh ? changesBetween(this.shown, entries) : null
    if (plan) await this.patch(plan)
    else await this.build(entries)
    this.shown = entries
    if (this.front && (raise || !plan)) await this.raise()
  }
  private async raise(): Promise<void> {
    await this.menu?.setAsAppMenu()
    const help = this.byId.get(`${this.prefix}help`)
    const windows = this.byId.get(`${this.prefix}window`)
    if (help && 'setAsHelpMenuForNSApp' in help) await help.setAsHelpMenuForNSApp()
    if (windows && 'setAsWindowsMenuForNSApp' in windows && windows !== this.told) {
      await windows.setAsWindowsMenuForNSApp()
      this.told = windows
    }
  }
  private async patch(plan: Plan): Promise<void> {
    await Promise.all(plan.refill.map((one) => this.refill(one)))
    await Promise.all(
      plan.changes.map(async (change) => {
        const native = this.byId.get(change.id)
        if (!native) return
        if ('setEnabled' in native && change.enabled !== undefined) {
          await native.setEnabled(change.enabled)
        }
        if ('setChecked' in native && change.checked !== undefined) {
          await native.setChecked(change.checked)
        }
        if ('setAccelerator' in native && change.accelerator !== undefined) {
          await native.setAccelerator(change.accelerator)
        }
      }),
    )
  }
  private async refill(entry: NativeSubmenu): Promise<void> {
    const submenu = this.byId.get(entry.id)
    const before = flatten(this.shown).find((one) => one.id === entry.id)
    if (!submenu || !('append' in submenu) || before?.kind !== 'submenu') return
    const built: Built = new Map()
    const items = await Promise.all(entry.items.map((one) => this.make(one, built)))
    const owned = (entries: NativeEntry[]) => entries.flatMap((one) => this.byId.get(one.id) ?? [])
    const inside = flatten(before.items)
    const gone = owned(inside)
    await Promise.all(owned(before.items).map((one) => submenu.remove(one)))
    await submenu.append(items)
    for (const one of inside) this.byId.delete(one.id)
    for (const [id, native] of built) this.byId.set(id, native)
    await close(gone)
  }
  private async build(entries: NativeEntry[]): Promise<void> {
    const { Menu } = await menus()
    const built: Built = new Map()
    try {
      const items = await Promise.all(entries.map((one) => this.make(one, built)))
      const menu = await Menu.new({ items })
      const before = [...this.byId.values(), ...(this.menu ? [this.menu] : [])]
      this.menu = menu
      this.byId = built
      await close(before)
    } catch (error) {
      await close(built.values())
      throw error
    }
  }
  private async make(entry: NativeEntry, built: Built): Promise<Native> {
    const api = await menus()
    let made: Native
    if (entry.kind === 'rule') {
      made = await api.PredefinedMenuItem.new({ item: 'Separator' })
    } else if (entry.kind === 'system') {
      const item = entry.item === 'About' ? { About: null } : entry.item
      made = await api.PredefinedMenuItem.new({ item, text: entry.text })
    } else if (entry.kind === 'submenu') {
      const items = await Promise.all(entry.items.map((one) => this.make(one, built)))
      made = await api.Submenu.new({ id: entry.id, text: entry.text, enabled: entry.enabled, items })
    } else {
      const options = {
        id: entry.id,
        text: entry.text,
        enabled: entry.enabled,
        ...(entry.accelerator ? { accelerator: entry.accelerator } : {}),
        action: (id: string) => this.dispatch(id),
      }
      made =
        entry.checked === undefined
          ? await api.MenuItem.new(options)
          : await api.CheckMenuItem.new({ ...options, checked: entry.checked })
    }
    built.set(entry.id, made)
    return made
  }
  private dispatch(id: string): void {
    const entry = this.live.get(id)
    const run = this.runs.get(id)
    if (!entry || !run) return
    const away = !document.hasFocus()
    if (entry.standIn) {
      this.standIn(entry.standIn, entry.key, standInWay(entry.key, this.seen, away))
      return
    }
    if (entry.key && letPass(entry.key, this.seen)) return
    const at: KeyboardAt = away ? 'away' : this.context?.view?.hasFocus ? 'note' : 'page'
    if (entry.key && !keyRuns(entry.anywhere, at)) return
    if (away) void takeKeyboard()
    run()
  }
  private standIn(action: StandIn, key: string | null, way: StandInWay): void {
    if (way === 'done') return
    const keystroke = key ? keystrokeOf(key) : null
    if (way === 'keystroke' && keystroke) {
      const event = new KeyboardEvent('keydown', { ...keystroke, bubbles: true, cancelable: true })
      ;(document.activeElement ?? document.body).dispatchEvent(event)
      if (event.defaultPrevented) return
    }
    void invoke('hand_to_keyboard', { action }).catch(() => undefined)
  }
}
export function followMenuBar(context: () => AppContext): void {
  void new MenuBar().follow(context)
}

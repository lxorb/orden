import type { IconNode } from 'lucide'
import type { Wires } from '../../crate/src/api'
import { invoke } from '../../platform/src/api'
import type { Hear } from '../../windows/src/api'
import { DIVIDER, menu, type MenuEntry } from '../../ui-kit/src/api'
import { grants, isAsk, siteOf, type Ask } from './permissions.svelte'
import { pages } from './pages.svelte'
import type { Rect } from './placing'

type MenuAsked = Wires['orden://web-menu']
type MenuItemAsked = MenuAsked['items'][number]
export type DialogAsked = Wires['orden://web-dialog']
export type PermissionAsked = Omit<Wires['orden://web-permission'], 'asks'> & { asks: Ask[] }
const SHOWN_HERE = ['menu', 'dialog', 'permission'] as const
function paneOf(tab: string): Rect | null {
  const page = pages.peek(tab)
  return page?.sent && !page.sent.away && page.sent.visible ? page.sent.pane : null
}
function onScreen(tab: string, at: Rect, zoom: number): Rect | null {
  const pane = paneOf(tab)
  if (!pane) return null
  return { x: pane.x + at.x * zoom, y: pane.y + at.y * zoom, width: at.width * zoom, height: at.height * zoom }
}
async function toFront(tab: string): Promise<void> {
  const { workspace } = await import('../../workspace/src/api')
  workspace.activate(tab)
  await invoke('show_window').catch(() => undefined)
}
export interface OwnRows {
  open: (url: string) => void
  mark: (name: string | null, kind: MenuItemAsked['kind']) => IconNode
}
export function menuRows(asked: MenuAsked, pick: (command: number) => void, own: OwnRows): MenuEntry[] {
  const rows = (items: readonly MenuItemAsked[]): MenuEntry[] =>
    items.map((one): MenuEntry => {
      if (one.kind === 'separator') return DIVIDER
      if (one.kind === 'submenu') {
        return {
          label: one.label,
          icon: own.mark(one.name ?? one.does, one.kind),
          disabled: !one.enabled,
          run: () => undefined,
          more: () => Promise.resolve(rows(one.items)),
        }
      }
      const opens = one.does === 'open-link' ? asked.link : one.does === 'open-image' ? asked.image : null
      return {
        label: one.label,
        icon: own.mark(one.name ?? one.does, one.kind),
        disabled: !one.enabled || (one.does !== null && opens === null),
        ...(one.kind === 'command' ? {} : { checked: one.checked }),
        run: () => (opens === null ? pick(one.command) : own.open(opens)),
      }
    })
  return rows(asked.items)
}
class Asked {
  dialogs = $state.raw<DialogAsked[]>([])
  permissions = $state.raw<PermissionAsked[]>([])
  private menuOpen: { tab: string; id: number; which: number } | null = null
  private watching = false
  dialogOf(tab: string): DialogAsked | null {
    return this.dialogs.find((one) => one.tab === tab) ?? null
  }
  permissionOf(tab: string): PermissionAsked | null {
    return this.permissions.find((one) => one.tab === tab) ?? null
  }
  async showMenu(asked: MenuAsked): Promise<void> {
    const [{ workspace }, { pageMark }] = await Promise.all([import('../../workspace/src/api'), import('./page-marks')])
    const at = onScreen(asked.tab, { x: asked.x, y: asked.y, width: 0, height: 0 }, asked.zoom)
    if (!at) {
      await this.menuPicked(asked.id, null)
      return
    }
    this.closeMenu()
    const done = { tab: asked.tab, id: asked.id, which: -1 }
    const pick = (command: number | null) => {
      if (this.menuOpen !== done) return null
      this.menuOpen = null
      return this.menuPicked(asked.id, command)
    }
    const rows = menuRows(asked, (command) => void pick(command), {
      open: (url) => {
        void pick(null)
        workspace.openPage(url, 'behind', asked.tab)
      },
      mark: pageMark,
    })
    this.menuOpen = done
    this.watchMenu()
    const shown = {
      type: 'contextmenu',
      clientX: at.x,
      clientY: at.y,
      buttons: 0,
      target: null,
      currentTarget: null,
      preventDefault: () => undefined,
      stopPropagation: () => undefined,
    } as unknown as MouseEvent
    done.which = menu.show('outside', shown, rows, { keys: asked.keys })
    if (!done.which) await pick(null)
  }
  private closeMenu() {
    const open = this.menuOpen
    if (!open) return
    this.menuOpen = null
    void this.menuPicked(open.id, null)
  }
  private watchMenu() {
    if (this.watching) return
    this.watching = true
    $effect.root(() => {
      $effect(() => {
        const which = menu.which
        const mine = this.menuOpen
        if (mine && which !== mine.which) queueMicrotask(() => this.dropMenu(mine))
      })
    })
  }
  private dropMenu(mine: { tab: string; id: number; which: number }) {
    if (this.menuOpen !== mine) return
    if (mine.which < 0 || menu.which === mine.which) return
    this.menuOpen = null
    void this.menuPicked(mine.id, null)
  }
  private menuPicked(id: number, command: number | null): Promise<unknown> {
    return invoke('web_menu_pick', { id, command }).catch(() => undefined)
  }
  heardDialog(asked: DialogAsked) {
    const known = this.dialogs.some((one) => one.tab === asked.tab && one.id === asked.id)
    if (!known) this.dialogs = [...this.dialogs, asked]
    if (asked.front) void toFront(asked.tab)
  }
  answerDialog(asked: DialogAsked, ok: boolean, typed: string | null = null, user: string | null = null) {
    this.dialogGone(asked.tab, asked.id)
    const answer = asked.kind === 'alert' ? true : ok
    const typing = asked.kind === 'prompt' || asked.kind === 'sign-in'
    const text = typing && answer ? (typed ?? '') : null
    const signed = asked.kind === 'sign-in' && answer ? { user: user ?? '' } : {}
    void invoke('web_dialog_answer', { id: asked.id, ok: answer, text, ...signed }).catch(() => undefined)
  }
  dialogGone(tab: string, id: number) {
    this.dialogs = this.dialogs.filter((one) => !(one.tab === tab && one.id === id))
  }
  heardPermission(asked: PermissionAsked) {
    const page = pages.peek(asked.tab)
    const privately = page?.inPrivate ?? false
    const site = siteOf(asked.origin)
    const said = asked.asks.map((one) => grants.said(site, one, privately))
    if (asked.asks.length === 0 || said.includes('block')) {
      this.answerPermission(asked, false, false)
      return
    }
    if (said.every((one) => one === 'allow')) {
      this.answerPermission(asked, true, false)
      return
    }
    this.permissions = [...this.permissions.filter((one) => !(one.tab === asked.tab && one.id === asked.id)), asked]
  }
  answerPermission(asked: PermissionAsked, allow: boolean, remember = true) {
    this.permissionGone(asked.tab, asked.id)
    if (remember) {
      const privately = pages.peek(asked.tab)?.inPrivate ?? false
      for (const one of asked.asks) grants.remember(siteOf(asked.origin), one, allow ? 'allow' : 'block', privately)
    }
    void invoke('web_permission_answer', { id: asked.id, allow }).catch(() => undefined)
  }
  permissionGone(tab: string, id: number) {
    this.permissions = this.permissions.filter((one) => !(one.tab === tab && one.id === id))
  }
  forget(tab: string) {
    for (const one of this.dialogs.filter((each) => each.tab === tab)) this.answerDialog(one, false)
    for (const one of this.permissions.filter((each) => each.tab === tab)) this.answerPermission(one, false, false)
  }
}
export const asked = new Asked()
export async function hearAsks(hear: Hear): Promise<void> {
  await hear('orden://web-menu', (said) => void asked.showMenu(said))
  await hear('orden://web-dialog', (said) => asked.heardDialog(said))
  await hear('orden://web-dialog-gone', ({ tab, id }) => asked.dialogGone(tab, id))
  await hear('orden://web-permission', (said) => {
    asked.heardPermission({ ...said, asks: said.asks.filter(isAsk) })
  })
  await hear('orden://web-permission-gone', ({ tab, id }) => asked.permissionGone(tab, id))
  await invoke('web_page_ui', { kinds: SHOWN_HERE }).catch(() => undefined)
}

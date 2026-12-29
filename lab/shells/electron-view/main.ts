import { WebContentsView } from 'electron'
import type { PageId } from '../../ui/host.ts'
import type { Held } from '../electron/core.ts'
import { guestPrefs, heldBy, hold, run } from '../electron/core.ts'
import type { Place } from '../electron/wire.ts'

interface Laid {
  view: WebContentsView
  place: Place | null
}
const laid = new Map<PageId, Laid>()
const CURSORS: Record<string, string> = { pointer: 'default', hand: 'pointer', ibeam: 'text', 'zoom-in': 'zoom-in', 'zoom-out': 'zoom-out', grab: 'grab', grabbing: 'grabbing', cross: 'crosshair', wait: 'wait', help: 'help', move: 'move', none: 'none', 'not-allowed': 'not-allowed', 'col-resize': 'col-resize', 'row-resize': 'row-resize' }

function detach({ shown, page }: Held): void {
  const view = laid.get(page.id)?.view
  if (view && !shown.window.isDestroyed()) shown.window.contentView.removeChildView(view)
}

function hide(one: Laid): void {
  if (one.place) one.view.setVisible(false)
  one.place = null
}

function put(held: Held, one: Laid, place: Place): void {
  const { view, place: before } = one
  const { contentView } = held.shown.window
  const { x, y, width, height, scale, radius, under } = place
  if (!before || before.under !== under) contentView.addChildView(view, under ? 0 : contentView.children.length)
  view.setBounds({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) })
  if (before?.radius !== radius) view.setBorderRadius(Math.round(radius))
  if (scale < 0.999) {
    const size = { width: Math.round(width / scale), height: Math.round(height / scale) }
    view.webContents.enableDeviceEmulation({ screenPosition: 'desktop', screenSize: size, viewSize: size, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: 0, scale })
  } else if (before && before.scale < 0.999) view.webContents.disableDeviceEmulation()
  if (!before) view.setVisible(true)
  one.place = place
}

run({
  name: 'C3. Electron, page as a view',
  patches: [
    'The place of every page is read on every frame and sent to the main process, which moves the view',
    'The round corners of a page are set on its view, the same on all four corners',
    'A page goes under the interface while a layer lies over any part of it, and back above it after',
    'The interface paints nothing behind a page, so the page shows through',
    'The colour behind the pages is painted by the window and follows the theme',
    'Moves, presses and the wheel over a page that is under the interface are sent on to it',
    'The pointer of such a page is set on the interface',
    'A page in the overview is made small with device emulation',
    'A control of the interface that gets the focus calls it back from the page',
    'Alert, confirm and prompt of a page are replaced by a script that asks the interface',
  ],
  prefs: {},
  clear: true,
  opened: () => {},
  created: (held) => {
    const view = new WebContentsView({ webPreferences: guestPrefs(held.page.profile) })
    view.setVisible(false)
    laid.set(held.page.id, { view, place: null })
    held.shown.window.contentView.addChildView(view, 0)
    hold(held, view.webContents)
    view.webContents.on('cursor-changed', (_event, type) => held.shown.ui.webContents.send('cursor', held.page.id, CURSORS[type] ?? 'default'))
    void view.webContents.loadURL(held.page.url).catch(() => {})
  },
  closed: (held) => {
    detach(held)
    laid.get(held.page.id)?.view.webContents.close()
    laid.delete(held.page.id)
  },
  move: async (held, to) => {
    const one = laid.get(held.page.id)
    if (!one) return false
    hide(one)
    to.window.contentView.addChildView(one.view, 0)
    return true
  },
  place: (shown, places) => {
    const seen = new Set(places.map(({ id }) => id))
    for (const [id, one] of laid) if (heldBy(id)?.shown === shown && !seen.has(id)) hide(one)
    for (const place of places) {
      const held = heldBy(place.id)
      const one = laid.get(place.id)
      if (held?.shown === shown && one) put(held, one, place)
    }
  },
  input: (held, input) => {
    if (!held.contents) return
    if (input.type === 'mouseDown') held.contents.focus()
    held.contents.sendInputEvent(input as Electron.MouseInputEvent)
  },
})

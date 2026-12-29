import { WebContentsView } from 'electron'
import type { PageId } from '../../ui/host.ts'
import type { Held, Shown } from '../electron/core.ts'
import { guestPrefs, heldBy, hold, run } from '../electron/core.ts'

const views = new Map<PageId, WebContentsView>()
const scales = new Map<PageId, number>()

function detach({ shown, page }: Held): void {
  const view = views.get(page.id)
  if (view && !shown.window.isDestroyed()) shown.window.contentView.removeChildView(view)
}

function raise(shown: Shown): void {
  shown.window.contentView.addChildView(shown.ui)
}

run({
  name: 'electron-view',
  patches: [
    'the rectangle of every page is read on every frame and sent to the main process',
    'the round corners of a page are set on its view, the same on all four corners',
    'the interface is lifted over the pages while a layer is open and put back after it',
    'the interface paints nothing behind a page, so the page shows through while it is lifted',
    'a page in the overview is made small with device emulation',
    'a control of the interface that gets the focus calls it back from the page',
    'alert, confirm and prompt of a page are replaced by a preload that asks the interface',
  ],
  prefs: {},
  clear: true,
  opened: () => {},
  created: (held) => {
    const view = new WebContentsView({ webPreferences: guestPrefs(held.page.profile) })
    view.setVisible(false)
    views.set(held.page.id, view)
    held.shown.window.contentView.addChildView(view)
    hold(held, view.webContents)
    void view.webContents.loadURL(held.page.url).catch(() => {})
  },
  closed: (held) => {
    detach(held)
    views.get(held.page.id)?.webContents.close()
    views.delete(held.page.id)
    scales.delete(held.page.id)
  },
  move: async (held, to) => {
    const view = views.get(held.page.id)
    if (!view) return false
    view.setVisible(false)
    to.window.contentView.addChildView(view, 0)
    return true
  },
  place: (shown, places) => {
    const seen = new Set(places.map(({ id }) => id))
    for (const [id, view] of views) if (heldBy(id)?.shown === shown && !seen.has(id)) view.setVisible(false)
    for (const { id, x, y, width, height, scale, radius } of places) {
      const view = views.get(id)
      if (!view || heldBy(id)?.shown !== shown) continue
      view.setBounds({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) })
      view.setBorderRadius(Math.round(radius))
      const small = scale < 0.999
      if (small || scales.has(id)) {
        if (small) {
          const size = { width: Math.round(width / scale), height: Math.round(height / scale) }
          view.webContents.enableDeviceEmulation({ screenPosition: 'desktop', screenSize: size, viewSize: size, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: 0, scale })
          scales.set(id, scale)
        } else {
          view.webContents.disableDeviceEmulation()
          scales.delete(id)
        }
      }
      view.setVisible(true)
    }
  },
  cover: (shown, covered) => {
    if (covered) raise(shown)
    else shown.window.contentView.addChildView(shown.ui, 0)
  },
})

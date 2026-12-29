import { webContents } from 'electron'
import type { BaseWindow, WebContents, WebPreferences } from 'electron'
import { guestPrefs, hold, run } from '../electron/core.ts'

interface Embedded extends WebContents {
  getEmbedToken(): string
  _setOwnerWindow(window: BaseWindow): void
}

const { create } = webContents as unknown as { create(options: WebPreferences & { type: 'webview' }): Embedded }

run({
  name: 'Electron, page in Surface Embed',
  patches: ['Alert, confirm and prompt of a page are replaced by a script that asks the interface'],
  prefs: { webviewTag: true },
  clear: false,
  created: (held) => {
    const contents = create({ ...guestPrefs(held.page.profile), type: 'webview' })
    contents._setOwnerWindow(held.shown.window)
    hold(held, contents)
    void contents.loadURL(held.page.url).catch(() => {})
  },
  closed: ({ contents }) => contents?.close(),
  token: ({ contents }) => (contents as Embedded).getEmbedToken(),
  move: async ({ contents }, to) => {
    ;(contents as Embedded)._setOwnerWindow(to.window)
    return true
  },
  opened: () => {},
  place: () => {},
  input: () => {},
})

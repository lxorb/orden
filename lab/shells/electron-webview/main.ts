import { guestPrefs, heldBy, hold, run, tell } from '../electron/core.ts'

run({
  name: 'C. Electron',
  patches: [
    'Alert, confirm and prompt of a page are replaced by a script that asks the interface',
    'A page is told to leave the full screen when the window leaves it, as macOS takes Escape for itself',
  ],
  prefs: { webviewTag: true },
  clear: false,
  created: () => {},
  closed: () => {},
  place: () => {},
  input: () => {},
  move: async () => false,
  opened: (shown) => {
    let next = ''
    shown.ui.webContents.on('will-attach-webview', (event, prefs, params) => {
      next = decodeURIComponent(/^about:blank#(.+)$/.exec(params.src ?? '')?.[1] ?? '')
      const held = heldBy(next)
      if (!held || held.shown !== shown) return event.preventDefault()
      for (const key of Object.keys(prefs)) Reflect.deleteProperty(prefs, key)
      Object.assign(prefs, guestPrefs(held.page.profile))
      params.src = held.page.url
    })
    shown.ui.webContents.on('did-attach-webview', (_event, contents) => {
      const held = heldBy(next)
      if (held) hold(held, contents)
      const leave = () => {
        for (const one of [contents, shown.ui.webContents]) void one.executeJavaScript('document.fullscreenElement && document.exitFullscreen()').catch(() => {})
        if (held) tell(held, { on: 'full', id: held.page.id, full: false })
      }
      shown.window.on('leave-full-screen', leave)
      contents.once('destroyed', () => shown.window.off('leave-full-screen', leave))
    })
  },
})

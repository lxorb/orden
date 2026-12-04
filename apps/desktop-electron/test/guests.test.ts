import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, ipcMain: {}, session: {}, webContents: {} }))
const { lets, locked, plainAgent, startsAt } = await import('../src/guests')
const OWN = 'tauri://localhost/index.html'
describe('a web tab element', () => {
  it('is only let in by Orden itself', () => {
    expect(lets(OWN, { partition: 'persist:web', src: 'https://a.test/' })).toBe(true)
    expect(lets('https://a.test/', { partition: 'persist:web', src: 'https://b.test/' })).toBe(false)
  })
  it('keeps to the web data Orden names', () => {
    expect(lets(OWN, { partition: 'persist:web-store_1', src: '' })).toBe(true)
    expect(lets(OWN, { partition: 'web-private', src: '' })).toBe(true)
    expect(lets(OWN, { partition: '', src: '' })).toBe(false)
    expect(lets(OWN, { partition: 'persist:orden', src: '' })).toBe(false)
    expect(lets(OWN, { src: 'https://a.test/' })).toBe(false)
  })
  it('starts only on the web or blank', () => {
    expect(startsAt('http://127.0.0.1:8765/')).toBe(true)
    expect(startsAt('about:blank')).toBe(true)
    expect(startsAt(undefined)).toBe(true)
    expect(startsAt('file:///etc/passwd')).toBe(false)
    expect(startsAt('tauri://localhost/')).toBe(false)
    expect(startsAt('javascript:alert(1)')).toBe(false)
    expect(startsAt('about:srcdoc')).toBe(false)
  })
  it('gets no preload, no Node and a sandbox whatever it asked for', () => {
    const prefs = locked({
      preload: '/tmp/x.js',
      nodeIntegration: true,
      nodeIntegrationInSubFrames: true,
      contextIsolation: false,
      sandbox: false,
      webSecurity: false,
      webviewTag: true,
      allowRunningInsecureContent: true,
    })
    expect(prefs).toEqual({
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
    })
  })
  it("tells sites it is Chrome, not Electron or Orden's shell", () => {
    const agent =
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) orden-electron/0.0.0 Chrome/156.0.7000.0 Electron/45.5.0 Safari/537.36'
    expect(plainAgent(agent)).toBe(
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.7000.0 Safari/537.36',
    )
  })
})

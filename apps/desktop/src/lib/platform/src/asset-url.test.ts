import { afterEach, expect, test, vi } from 'vitest'

type Tauri = typeof import('./tauri')
const underHttp = (path: string) => `http://asset.localhost/${encodeURIComponent(path)}`
const underScheme = (path: string) => `asset://localhost/${encodeURIComponent(path)}`
async function inBrowser(): Promise<Tauri> {
  vi.resetModules()
  delete (globalThis as { window?: unknown }).window
  return import('./tauri')
}
async function inApp(convertFileSrc: (path: string) => string): Promise<Tauri> {
  vi.resetModules()
  ;(globalThis as { window?: unknown }).window = {
    __TAURI_INTERNALS__: { convertFileSrc },
    __TAURI_OS_PLUGIN_INTERNALS__: { platform: 'windows' },
  }
  return import('./tauri')
}
afterEach(() => {
  delete (globalThis as { window?: unknown }).window
})
test('the app shows a picture by the asset protocol, and reads both shapes of it back', async () => {
  const { assetPath, assetUrl, showAssetsFrom } = await inApp(underHttp)
  showAssetsFrom({ url: () => 'blob:held', path: () => '/held' })
  expect(assetUrl('C:/Read me/a#b.png')).toBe('http://asset.localhost/C%3A%2FRead%20me%2Fa%23b.png')
  expect(assetPath(underHttp('C:/Read me/a#b.png'))).toBe('C:/Read me/a#b.png')
  expect(assetPath(underScheme('/Users/emil/Notes/pic.png'))).toBe('/Users/emil/Notes/pic.png')
  expect(assetPath('blob:held')).toBeNull()
})
test('a browser shows a picture from its own store, or as whoever holds the file gives it', async () => {
  const { assetPath, assetUrl, showAssetsFrom } = await inBrowser()
  showAssetsFrom({
    url: (path) => (path === '/Work/pic.png' ? 'blob:held' : null),
    path: (url) => (url === 'blob:held' ? '/Work/pic.png' : null),
  })
  expect([assetUrl('/Work/pic.png'), assetPath('blob:held')]).toEqual(['blob:held', '/Work/pic.png'])
  expect(assetUrl('/Read me/a#b.png')).toBe('/asset/Read%20me/a%23b.png')
  expect(assetPath('/asset/Read%20me/a%23b.png')).toBe('/Read me/a#b.png')
  expect(assetPath('blob:other')).toBeNull()
})
test('neither reads an address it did not make', async () => {
  for (const { assetPath } of [await inBrowser(), await inApp(underHttp)]) {
    expect(['assets/pic.png', 'https://example.com/pic.png', 'data:image/png;base64,AA'].map(assetPath)).toEqual([
      null,
      null,
      null,
    ])
  }
})
test('a picture a note names is found from the note, and one off the network stays where it points', async () => {
  vi.resetModules()
  const { imageUrl } = await import('./images')
  expect(imageUrl('../assets/pic.png', '/Work/notes/Q1.md')).toBe('/asset/Work/assets/pic.png')
  expect(imageUrl('https://example.com/pic.png', '/Work/Q1.md')).toBe('https://example.com/pic.png')
})

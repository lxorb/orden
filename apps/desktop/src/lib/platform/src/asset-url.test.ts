import { afterEach, expect, test, vi } from 'vitest'
import { assetType } from './asset-route'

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
  const { assetPath, assetUrl, nameAssetsBy } = await inApp(underHttp)
  nameAssetsBy(() => '/held')
  expect(assetUrl('C:/Read me/a#b.png')).toBe('http://asset.localhost/C%3A%2FRead%20me%2Fa%23b.png')
  expect(assetPath(underHttp('C:/Read me/a#b.png'))).toBe('C:/Read me/a#b.png')
  expect(assetPath(underScheme('/Users/emil/Notes/pic.png'))).toBe('/Users/emil/Notes/pic.png')
  expect(assetPath('blob:held')).toBeNull()
})
test('a browser gives a stored picture one address, however its path was written, and reads it back', async () => {
  const { assetPath, assetUrl, nameAssetsBy } = await inBrowser()
  for (const path of ['/Work/assets/pic.png', '/Read me/100% done/a#b.png', '/Work/a?b/c.png', '/Work/пример.png'])
    expect(assetPath(assetUrl(path))).toBe(path)
  expect(assetUrl('Work//notes/../assets/pic.png')).toBe(assetUrl('/Work/assets/pic.png'))
  expect(assetPath(assetUrl('/Work/a.png').replace('a.png', '%ZZ.png'))).toBeNull()
  nameAssetsBy((url) => (url === 'blob:held' ? '/Work/pic.png' : null))
  expect([assetPath('blob:held'), assetPath('blob:other')]).toEqual(['/Work/pic.png', null])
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
  const { assetPath } = await inBrowser()
  const { imageUrl } = await import('./images')
  expect(assetPath(imageUrl('../assets/pic.png', '/Work/notes/Q1.md'))).toBe('/Work/assets/pic.png')
  expect(imageUrl('https://example.com/pic.png', '/Work/Q1.md')).toBe('https://example.com/pic.png')
})
test.each([
  ['/Work/a.JPEG', undefined, 'image/jpeg'],
  ['/Work/a.svg', 'image/svg', 'image/svg+xml'],
  ['/Work/a.wat', 'application/wat', 'application/wat'],
  ['noextension', undefined, 'application/octet-stream'],
])('%j kept as %j is sent as %j: its name is asked first, since old rows are wrong', (path, kept, type) => {
  expect(assetType(path, kept)).toBe(type)
})

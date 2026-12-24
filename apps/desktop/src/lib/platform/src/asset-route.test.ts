import { expect, test } from 'vitest'
import { ASSET_ROUTE, assetRoute, assetStorePath, assetType } from './asset-route'

test('a stored picture has one address, however its path was written, and the address names it again', () => {
  expect(assetRoute('Work//notes/../assets/pic.png')).toBe('/asset/Work/assets/pic.png')
  expect(assetRoute('/Read me/100% done/a#b.png')).toBe('/asset/Read%20me/100%25%20done/a%23b.png')
  for (const path of ['/Work/assets/pic.png', '/Read me/100% done/a#b.png', '/Work/a?b/c.png', '/Work/пример.png']) {
    expect(assetStorePath(assetRoute(path))).toBe(path)
    expect(assetStorePath(`https://orden.so${assetRoute(path)}`)).toBe(path)
  }
})
test.each([
  'assets/pic.png',
  '/assets/index-a1b2.js',
  'https://example.com/pic.png',
  'data:image/png;base64,AA',
  '/Work/asset/pic.png',
  ASSET_ROUTE,
  '/asset/Work/%ZZ.png',
])('%j is the address of no stored picture', (address) => {
  expect(assetStorePath(address)).toBeNull()
})
test.each([
  ['/Work/a.JPEG', undefined, 'image/jpeg'],
  ['/Work/a.svg', 'image/svg', 'image/svg+xml'],
  ['/Work/a.wat', 'application/wat', 'application/wat'],
  ['noextension', undefined, 'application/octet-stream'],
])('%j kept as %j is sent as %j: its name is asked first, since old rows are wrong', (path, kept, type) => {
  expect(assetType(path, kept)).toBe(type)
})

import { mount, unmount } from 'svelte'
import { expect, onTestFinished, test, vi } from 'vitest'
import WebSite from '../../src/lib/web-tab/src/WebSite.svelte'
import { settle } from './settle'

const world = vi.hoisted((): { certificate: unknown } => ({ certificate: null }))
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  invoke: (command: string) => Promise.resolve(command === 'web_certificate' ? world.certificate : undefined),
}))
const chain = ['example.com', 'R3', 'ISRG Root X1'].map((name, at, all) => ({
  to: { name, organization: [] },
  by: { name: all[at + 1] ?? name, organization: [] },
  from: 0,
  until: 1,
  serial: '01',
  sha256: `${name}-print`,
  root: at === 2,
}))
test.each([
  ['https://example.com/', { secure: true, separately: false, chain }, 'Connection is secure', 'example.com-print'],
  [
    'https://example.com/',
    { secure: false, separately: false, chain },
    'Connection is not secure',
    'example.com-print',
  ],
  ['https://example.com/', null, '', 'The certificate could not be read.'],
  ['http://example.com/', { secure: true, separately: false, chain }, 'Connection is not secure', ''],
])('the connection of %s with %o is called what it is', async (url, certificate, says, shows) => {
  world.certificate = certificate
  const props = { url, site: 'example.com', tab: 'tab-1', onclose: () => undefined }
  const app = mount(WebSite, { target: document.body, props })
  onTestFinished(() => unmount(app))
  await settle()
  const line = document.querySelector<HTMLElement>('.how')
  expect(line?.textContent).toContain(says)
  line?.click()
  await settle()
  expect(document.body.textContent.replaceAll('\u200b', '')).toContain(shows)
})

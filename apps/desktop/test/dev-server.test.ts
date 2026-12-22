import { globSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { createServer, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, expect, test } from 'vitest'

const HERE = resolve(import.meta.dirname, '..')
const STARTED = /new Worker\(\s*new URL\('([^']+)'|from '([^']+)\?worker/g
const pages = globSync('*.html', { cwd: HERE }).filter((one) => one !== 'home.html')
const workers = globSync('src/**/*.{ts,svelte}', { cwd: HERE }).flatMap((file) =>
  [...readFileSync(join(HERE, file), 'utf8').matchAll(STARTED)].map(([, url, imported]) =>
    `/${relative(HERE, resolve(HERE, dirname(file), url ?? `${String(imported)}.ts`))}`.replace(/\\/g, '/'),
  ),
)
let server: ViteDevServer
let origin = ''
async function served(path: string): Promise<string> {
  const answer = await fetch(origin + path)
  const said = await answer.text()
  if (!answer.ok) throw new Error(`${path} is answered ${answer.status}: ${said.slice(0, 400)}`)
  return said
}
const firstOf = (code: string, own: RegExp) =>
  [...code.matchAll(own)].map(([, path]) => path).find((one) => !one?.startsWith('/@vite/'))
beforeAll(async () => {
  server = await createServer({
    root: HERE,
    configFile: join(HERE, 'vite.config.ts'),
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true },
    server: { port: 0, host: '127.0.0.1', hmr: false, watch: null },
  })
  await server.listen()
  const at = server.httpServer?.address()
  if (!at || typeof at === 'string') throw new Error('the dev server has no port')
  origin = `http://127.0.0.1:${at.port}`
})
afterAll(() => server.close())
test.each(pages)('the dev server serves %s with every script it names, the floor first', async (page) => {
  const scripts = /<script[^>]*\ssrc="([^"]+)"/g
  const html = await served(`/${page}`)
  expect(firstOf(html, scripts)).toBe('/src/floor.ts')
  for (const [, src = ''] of html.matchAll(scripts)) await served(src)
})
test('there are workers to ask for', () => expect(workers.length).toBeGreaterThan(5))
test.each(workers)('the dev server serves the worker %s with the floor first', async (worker) => {
  const code = await served(`${worker}?worker_file&type=module`)
  expect(firstOf(code, /^import\s*(?:[^'"]*from\s*)?["']([^"']+)["']/gm)).toBe('/src/floor.ts')
})

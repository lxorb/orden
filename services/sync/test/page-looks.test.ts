import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { servePublished } from '../src/sync-server-blog/src/api'
import { PAGE_CSS } from '../src/sync-server-blog/src/style'
import { page, refusal } from '../src/sync-server-chats/src/oauth/consent'
import { reportPage } from '../src/sync-server-feedback/src/feedback-page'
import { call, signIn, testEnv, type TestEnv } from './harness'
import { type Drift, driftOf, styleOf, themeSets } from './page-looks'

type Allowed = Record<keyof Drift, number>
const BASELINE = JSON.parse(
  readFileSync(fileURLToPath(new URL('./page-looks.baseline.json', import.meta.url)), 'utf8'),
) as Record<string, Allowed>
const KINDS = ['fonts', 'colors', 'radii'] as const
let env: TestEnv
beforeEach(() => {
  env = testEnv()
})
afterEach(() => env.close())
async function published(path: string): Promise<string> {
  const answer = await servePublished(env, new URL(`https://orden.so${path}`), new Request(`https://orden.so${path}`))
  return `${styleOf(await answer.text())}\n${PAGE_CSS}`
}
async function publishedNote(): Promise<string> {
  const token = await signIn(env, 'a@b.dev')
  const space = (await call(env, '/v1/spaces', { token, body: { name: 'Field notes' } })).json.space.id
  const made = await call(env, `/v1/spaces/${space}/notes`, {
    token,
    body: { path: 'Trip.md', content: '# Trip\n\nFirst **day**, with `code`.\n\n- [ ] pack\n' },
  })
  env.db
    .prepare(
      'insert into published_notes (note_id, space_id, slug, options, published_at, updated_at) values (?, ?, ?, ?, 1, 1)',
    )
    .run(made.json.note.id, space, 'trip-a1', '{}')
  return published('/p/trip-a1')
}
const PAGES: Record<string, () => Promise<string>> = {
  consent: async () => styleOf(await page(env, refusal('That link has expired.')).text()),
  'published note': publishedNote,
  'published 404': () => published('/p/nothing-here'),
  feedback: async () => styleOf(reportPage(null)),
  'address undo': async () => styleOf((await call(env, '/v1/account/undo/nothing')).text),
}
describe('a page the server draws keeps to the theme', () => {
  for (const [name, css] of Object.entries(PAGES)) {
    test(`${name}: no more fonts, colours and radii off the theme than the baseline holds`, async () => {
      const drift = driftOf(await css())
      const allowed = BASELINE[name]
      expect(allowed, `${name} has no line in page-looks.baseline.json`).toBeDefined()
      for (const kind of KINDS) {
        const held = allowed?.[kind] ?? 0
        expect(
          drift[kind].length,
          `${name} has ${drift[kind].length} ${kind} off the theme where the baseline allows ${held}: ${drift[kind].join(' | ')}`,
        ).toBeLessThanOrEqual(held)
        if (drift[kind].length < held) {
          console.warn(`lower page-looks.baseline.json: ${name} ${kind} ${held} to ${drift[kind].length}`)
        }
      }
    })
  }
})
describe('the theme check', () => {
  test('reads its colours and radii from the themes package', () => {
    const sets = themeSets()
    expect(sets.colors.has('#5b4be0')).toBe(true)
    expect(sets.colors.has('#7c6bf526')).toBe(true)
    expect(sets.radii.has('9px')).toBe(true)
  })
  test('finds a page drawn by hand', () => {
    const drift = driftOf(
      'body{font:15px/1.5 Arial,sans-serif;color:#123456}.card{border-radius:12px;background:rgb(1,2,3)}',
    )
    expect(drift.fonts).toHaveLength(2)
    expect(drift.colors).toEqual(['#010203', '#123456'])
    expect(drift.radii).toEqual(['12px'])
  })
  test('passes a page drawn with the tokens', () => {
    const drift = driftOf(
      styleOf(
        '<style>:root{--edge:#fff}body{font-family:var(--font-ui);color:#1a1d23;background:rgb(91 75 224 / 0.1)}' +
          'pre{font-family:var(--font-mono)}.card{border-radius:var(--radius-md);border:1px solid var(--edge)}' +
          'button{font:inherit;border-radius:9px 50%}</style><p style="color:#5b4be0">x</p>',
      ),
    )
    expect(drift).toEqual({ fonts: [], colors: [], radii: [] })
  })
})

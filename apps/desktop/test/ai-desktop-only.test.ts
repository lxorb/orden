import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { carriesAi, carriesWebBackend } from '../carries'
import { releaseHistory } from '../../../scripts/release-notes.mjs'

const app = resolve(import.meta.dirname, '..')
const built = mkdtempSync(join(tmpdir(), 'orden-web-'))
const AI =
  /\/src\/lib\/(?:ai-chat|ai-sidebar|ai-providers|agents|mcp-servers|agent-verbs|agent-host|agent-docs|agent-protocol)\/src\//
const WAYS_IN = [
  'ai_thread_write',
  'ai_accounts_read',
  'ai_cli_ask',
  'ai_agent_call',
  'chatgpt_sign_in',
  'anthropic-dangerous-direct-browser-access',
  'Connect an LLM to your notes',
  'LLM access',
  'Do with AI',
  'Stop agents',
  'AI block',
  'Chat priorities',
  'Add an AI provider',
  'Quick question',
  'Selection to the AI panel',
  'Approve what the AI asks',
  'Deny what the AI asks',
  'Next effort',
]
let code: string[] = []
let sources: string[] = []
beforeAll(() => {
  execFileSync('pnpm', ['exec', 'vite', 'build', '--mode', 'web', '--sourcemap', '--outDir', built, '--emptyOutDir'], {
    cwd: app,
    stdio: 'pipe',
    shell: process.platform === 'win32',
    env: { ...process.env, NODE_ENV: 'production', TAURI_ENV_PLATFORM: '' },
  })
  const assets = join(built, 'assets')
  const names = readdirSync(assets)
  const news = (releaseHistory(app) as { added: string[] }[]).flatMap((one) => one.added)
  const withoutNews = (text: string) =>
    news.reduce((left, line) => left.split(line).join('').split(JSON.stringify(line).slice(1, -1)).join(''), text)
  code = names.filter((one) => one.endsWith('.js')).map((one) => withoutNews(readFileSync(join(assets, one), 'utf8')))
  sources = names
    .filter((one) => one.endsWith('.js.map'))
    .flatMap((one) => (JSON.parse(readFileSync(join(assets, one), 'utf8')) as { sources: string[] }).sources)
}, 300_000)
afterAll(() => {
  rmSync(built, { recursive: true, force: true })
})
describe('AI on the desktop only', () => {
  test('the web and both phones build without it, every desktop with it', () => {
    expect(carriesAi('web', '')).toBe(false)
    expect(carriesAi('production', 'android')).toBe(false)
    expect(carriesAi('production', 'ios')).toBe(false)
    for (const desktop of ['windows', 'macos', 'darwin', 'linux', ''])
      expect(carriesAi('production', desktop)).toBe(true)
  })
  test('the web build carries no module of the AI', () => {
    expect(sources.length).toBeGreaterThan(100)
    expect(sources.filter((one) => AI.test(one.replace(/\\/g, '/')))).toEqual([])
  })
  test('and no way into it', () => {
    expect(code.length).toBeGreaterThan(100)
    expect(WAYS_IN.filter((word) => code.some((one) => one.includes(word)))).toEqual([])
  })
})
describe('the web backend out of what Tauri builds for a phone', () => {
  test('every phone build of Tauri goes without it, a browser drive of a phone app and every other build with it', () => {
    expect(carriesWebBackend('android', 'aarch64-linux-android')).toBe(false)
    expect(carriesWebBackend('android', 'x86_64-linux-android')).toBe(false)
    expect(carriesWebBackend('ios', 'aarch64-apple-ios-sim')).toBe(false)
    expect(carriesWebBackend('android', '')).toBe(true)
    expect(carriesWebBackend('', '')).toBe(true)
    for (const [desktop, triple] of [
      ['windows', 'x86_64-pc-windows-msvc'],
      ['macos', 'aarch64-apple-darwin'],
      ['linux', 'x86_64-unknown-linux-gnu'],
    ])
      expect(carriesWebBackend(desktop, triple)).toBe(true)
  })
  test('the web build carries it, its search worker too', () => {
    const held = sources.map((one) => one.replace(/\\/g, '/'))
    for (const file of ['web-backend/src/web/commands.ts', 'web-backend/src/web/search-worker.ts'])
      expect(
        held.some((one) => one.endsWith(file)),
        file,
      ).toBe(true)
  })
})

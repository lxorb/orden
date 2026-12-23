import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { carriesAi, carriesWebBackend } from '../carries'

const AI =
  /\/src\/lib\/(?:ai-chat|ai-sidebar|ai-providers|agents|mcp-servers|agent-verbs|agent-host|agent-docs|agent-protocol)\/src\//
test.each([
  ['web', '', '', false, true],
  ['production', 'android', 'aarch64-linux-android', false, false],
  ['production', 'ios', 'aarch64-apple-ios-sim', false, false],
  ['production', 'windows', 'x86_64-pc-windows-msvc', true, true],
  ['production', 'macos', 'aarch64-apple-darwin', true, true],
  ['production', 'linux', 'x86_64-unknown-linux-gnu', true, true],
])('a %s build for "%s" (%s) carries the AI: %s, and the web backend: %s', (mode, platform, triple, ai, backend) => {
  expect(carriesAi(mode, platform)).toBe(ai)
  expect(carriesWebBackend(platform, triple)).toBe(backend)
})
test('the built web app holds no module of the AI, and the web backend with its search worker', () => {
  const out = mkdtempSync(join(tmpdir(), 'orden-web-'))
  try {
    execFileSync('pnpm', ['exec', 'vite', 'build', '--mode', 'web', '--sourcemap', '--outDir', out, '--emptyOutDir'], {
      cwd: join(import.meta.dirname, '..'),
      stdio: 'pipe',
      shell: process.platform === 'win32',
      env: { ...process.env, NODE_ENV: 'production', TAURI_ENV_PLATFORM: '' },
    })
    const sources = readdirSync(join(out, 'assets'))
      .filter((name) => name.endsWith('.js.map'))
      .flatMap((name) => (JSON.parse(readFileSync(join(out, 'assets', name), 'utf8')) as { sources: string[] }).sources)
      .map((name) => name.replaceAll('\\', '/'))
    expect(sources.filter((name) => AI.test(name))).toEqual([])
    for (const file of ['web-backend/src/web/commands.ts', 'web-backend/src/web/search-worker.ts'])
      expect(
        sources.some((name) => name.endsWith(file)),
        file,
      ).toBe(true)
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}, 300_000)
